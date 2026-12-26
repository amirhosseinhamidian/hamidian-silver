import { ConflictException } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client';
import { ProductStatus, VariantInventoryMode } from '../../generated/prisma/enums';

export type VariantQuantity = Readonly<{ variantId: string; quantity: number }>;

type ResolveInventoryRequirementsOptions = Readonly<{
  requirePurchasable?: boolean;
  lockProducts?: boolean;
}>;

function isPurchasable(variant: {
  isActive: boolean;
  deletedAt: Date | null;
  product: { status: ProductStatus; deletedAt: Date | null };
}) {
  return (
    variant.isActive &&
    !variant.deletedAt &&
    variant.product.status === ProductStatus.ACTIVE &&
    !variant.product.deletedAt
  );
}

function addRequirement(requirements: Map<string, number>, variantId: string, quantity: number) {
  const next = (requirements.get(variantId) ?? 0) + quantity;
  if (!Number.isSafeInteger(next) || next <= 0) {
    throw new ConflictException('Composite product inventory quantity is invalid.');
  }
  requirements.set(variantId, next);
}

export async function resolveVariantInventoryRequirements(
  transaction: Prisma.TransactionClient,
  items: readonly { variantId: string | null; quantity: number }[],
  options: ResolveInventoryRequirementsOptions = {},
): Promise<Map<string, number>> {
  const requested = new Map<string, number>();
  for (const item of items) {
    if (!Number.isSafeInteger(item.quantity) || item.quantity <= 0) {
      throw new ConflictException('Product quantity is invalid.');
    }
    if (item.variantId !== null) addRequirement(requested, item.variantId, item.quantity);
  }

  if (!requested.size) return requested;

  // Lightweight transaction adapters can omit catalog delegates for direct inventory operations.
  if (!transaction.productVariant?.findMany) return requested;

  if (options.requirePurchasable && options.lockProducts !== false && requested.size > 0) {
    const variantIds = Prisma.join([...requested.keys()].map((id) => Prisma.sql`${id}::uuid`));
    // Serialize final reservation with watch retirement and recheck availability after acquiring the locks.
    await transaction.$queryRaw`
      SELECT product."id" FROM "products" AS product
      WHERE product."id" IN (
        SELECT "productId" FROM "product_variants" WHERE "id" IN (${variantIds})
        UNION
        SELECT component."productId"
        FROM "product_variant_components" AS recipe
        JOIN "product_variants" AS component ON component."id" = recipe."componentVariantId"
        WHERE recipe."bundleVariantId" IN (${variantIds})
      )
      ORDER BY product."id" FOR SHARE OF product
    `;
  }

  const variants = await transaction.productVariant.findMany({
    where: { id: { in: [...requested.keys()] } },
    select: {
      id: true,
      inventoryMode: true,
      isActive: true,
      deletedAt: true,
      product: { select: { status: true, deletedAt: true } },
      bundleComponents: {
        select: {
          quantity: true,
          componentVariant: {
            select: {
              id: true,
              inventoryMode: true,
              isActive: true,
              deletedAt: true,
              product: { select: { status: true, deletedAt: true } },
            },
          },
        },
      },
    },
  });

  if (variants.length !== requested.size) {
    throw new ConflictException('One or more product variants no longer exist.');
  }

  const requirements = new Map<string, number>();
  for (const variant of variants) {
    const requestedQuantity = requested.get(variant.id);
    if (!requestedQuantity) continue;

    if (options.requirePurchasable && !isPurchasable(variant)) {
      throw new ConflictException('A product variant is no longer available for sale.');
    }

    if (variant.inventoryMode !== VariantInventoryMode.COMPONENTS) {
      addRequirement(requirements, variant.id, requestedQuantity);
      continue;
    }

    if ((variant.bundleComponents ?? []).length === 0) {
      throw new ConflictException('Composite product option has no inventory components.');
    }

    for (const component of variant.bundleComponents ?? []) {
      const target = component.componentVariant;
      if (target.inventoryMode !== VariantInventoryMode.OWN) {
        throw new ConflictException('Nested composite product options are not supported.');
      }
      if (options.requirePurchasable && !isPurchasable(target)) {
        throw new ConflictException('A composite product component is not available for sale.');
      }
      addRequirement(requirements, target.id, requestedQuantity * component.quantity);
    }
  }

  return requirements;
}
