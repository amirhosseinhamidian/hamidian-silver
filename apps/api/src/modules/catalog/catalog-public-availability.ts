import { dedicatedStockEnabled } from '../inventory/dedicated-order-stock';
import {
  ProductPurchaseMode,
  ProductStatus,
  SizeMode,
  VariantInventoryMode,
} from '../../generated/prisma/enums';

export const publicCatalogProductWhere = { status: ProductStatus.ACTIVE, deletedAt: null } as const;

export const dedicatedFreeLotSelect = {
  where: { disposition: 'AVAILABLE' as const, quantity: { gt: 0 } },
  select: { quantity: true, reserved: true },
};
export const publicInventorySelect = {
  dedicatedLots: dedicatedFreeLotSelect,
  onHand: true,
  reserved: true,
  warehouse: { select: { isActive: true, deletedAt: true } },
} as const;

export const availabilitySelect = {
  inventoryMode: true,
  inventories: { select: publicInventorySelect },
  size: {
    select: {
      isActive: true,
      deletedAt: true,
      group: { select: { isActive: true, deletedAt: true } },
    },
  },
  bundleComponents: {
    select: {
      quantity: true,
      componentVariant: {
        select: {
          inventoryMode: true,
          isActive: true,
          deletedAt: true,
          inventories: { select: publicInventorySelect },
        },
      },
    },
  },
} as const;

type Inventory = {
  onHand: number;
  reserved: number;
  dedicatedLots?: readonly { quantity: number; reserved: number }[];
  warehouse: { isActive: boolean; deletedAt: Date | null };
};
type InventoryVariant = { inventoryMode: VariantInventoryMode; inventories: readonly Inventory[] };
type AvailableVariant = InventoryVariant & {
  size: {
    isActive: boolean;
    deletedAt: Date | null;
    group: { isActive: boolean; deletedAt: Date | null };
  } | null;
  bundleComponents: readonly {
    quantity: number;
    componentVariant: InventoryVariant & { isActive: boolean; deletedAt: Date | null };
  }[];
};

export function dedicatedAvailable(lots?: readonly { quantity: number; reserved: number }[]) {
  return dedicatedStockEnabled()
    ? (lots ?? []).reduce((total, lot) => total + Math.max(0, lot.quantity - lot.reserved), 0)
    : 0;
}

function ownStock(inventories: readonly Inventory[], dedicated = false) {
  return inventories.reduce(
    (total, { onHand, reserved, warehouse, dedicatedLots }) =>
      warehouse.isActive && !warehouse.deletedAt
        ? total + (dedicated ? dedicatedAvailable(dedicatedLots) : Math.max(0, onHand - reserved))
        : total,
    0,
  );
}

export function variantAvailableQuantity(variant: AvailableVariant, sizeMode: SizeMode) {
  const { size, inventories, inventoryMode, bundleComponents } = variant;
  if (
    sizeMode === SizeMode.SIZED &&
    (!size?.isActive || size.deletedAt || !size.group.isActive || size.group.deletedAt)
  )
    return 0;
  if (inventoryMode !== VariantInventoryMode.COMPONENTS)
    return Math.max(ownStock(inventories), ownStock(inventories, true));
  if (!bundleComponents.length) return 0;
  const capacity = (dedicated: boolean) =>
    Math.min(
      ...bundleComponents.map(({ quantity, componentVariant }) =>
        quantity > 0 &&
        componentVariant.isActive &&
        !componentVariant.deletedAt &&
        componentVariant.inventoryMode === VariantInventoryMode.OWN
          ? Math.floor(ownStock(componentVariant.inventories, dedicated) / quantity)
          : 0,
      ),
    );
  return Math.max(capacity(false), capacity(true));
}

export function productAvailableQuantity(
  purchaseMode: ProductPurchaseMode,
  quantities: readonly number[],
) {
  return quantities.reduce(
    (total, quantity) =>
      purchaseMode === ProductPurchaseMode.COMPOSITE ? Math.max(total, quantity) : total + quantity,
    0,
  );
}
