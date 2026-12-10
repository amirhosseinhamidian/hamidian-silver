import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../src/infrastructure/database/prisma.service';
import { CatalogService } from '../src/modules/catalog/catalog.service';
import type { PublicMediaUrlService } from '../src/modules/catalog/public-media-url.service';
import { OrdersService } from '../src/modules/orders/orders.service';

it('reviews a mixed browser basket without losing a still-published product', async () => {
  const db = new PrismaService(new ConfigService());
  const orders = new OrdersService(db);
  const catalog = new CatalogService(db, {} as PublicMediaUrlService);
  const key = randomUUID();
  const ids: string[] = [];
  const inventoryIds: string[] = [];
  let createdWarehouse: string | undefined;
  try {
    const currentDefault = await db.warehouse.findFirst({
      where: { isDefault: true, isActive: true, deletedAt: null },
    });
    const warehouse =
      currentDefault ??
      (await db.warehouse.create({ data: { code: key, name: key, isDefault: true } }));
    if (!currentDefault) createdWarehouse = warehouse.id;
    const addProduct = async (name: string, status: 'ACTIVE' | 'ARCHIVED', onHand: number) => {
      const product = await db.product.create({
        data: {
          name,
          slug: `${key}-${ids.length}`,
          status,
          salePriceToman: 85_000,
          compareAtPriceToman: 100_000,
          variants: { create: { sku: `${key}-${ids.length}` } },
        },
        include: { variants: true },
      });
      ids.push(product.id);
      const variant = product.variants[0];
      const stock = await db.inventory.create({
        data: { warehouseId: warehouse.id, variantId: variant.id, onHand },
      });
      inventoryIds.push(stock.id);
      return { product, selection: { variantId: variant.id, quantity: 3 } };
    };
    const retired = await addProduct('Archived watch', 'ARCHIVED', 4);
    const silver = await addProduct('Silver ring', 'ACTIVE', 1);
    const empty = await addProduct('Sold-out pendant', 'ACTIVE', 0);
    const review = await orders.reviewCart([retired.selection, silver.selection, empty.selection]);
    expect(review.lines).toEqual([
      null,
      expect.objectContaining({
        variantId: silver.selection.variantId,
        quantity: 1,
        maxQuantity: 1,
        unitSalePriceToman: 85_000,
        unitCompareAtPriceToman: 100_000,
      }),
      expect.objectContaining({
        variantId: empty.selection.variantId,
        quantity: 0,
        maxQuantity: 0,
      }),
    ]);
    const wishlist = await catalog.reviewWishlist([
      retired.product.id,
      silver.product.id,
      empty.product.id,
    ]);
    expect(wishlist.items.map(({ id }) => id).sort()).toEqual(
      [empty.product.id, silver.product.id].sort(),
    );
  } finally {
    await db.inventory.deleteMany({ where: { id: { in: inventoryIds } } });
    await db.product.deleteMany({ where: { id: { in: ids } } });
    if (createdWarehouse) await db.warehouse.delete({ where: { id: createdWarehouse } });
    await db.$disconnect();
  }
});
