import { describe, expect, it } from 'vitest';
import type { CartItem } from './cart-state';
import { reconcileCartReview } from './cart-review';

function item(variantId: string): CartItem {
  return {
    key: `${variantId}:NONE`,
    variantId,
    productSlug: variantId,
    productName: variantId,
    variantLabel: 'Standard',
    media: null,
    unitSalePriceToman: 80_000,
    unitCompareAtPriceToman: 90_000,
    platingType: null,
    unitPlatingPriceToman: 0,
    platingLeadTimeDays: 0,
    quantity: 2,
    maxQuantity: 3,
  };
}

describe('reconcileCartReview', () => {
  it('removes only missing selections and refreshes price and quantity of the available line', () => {
    const available = item('silver');
    const outOfStock = item('pendant');
    const result = reconcileCartReview([item('archived'), available, outOfStock], {
      lines: [
        null,
        { ...available, unitSalePriceToman: 60_000, quantity: 1, maxQuantity: 1 },
        { ...outOfStock, quantity: 0, maxQuantity: 0 },
      ],
    });

    expect(result?.items).toEqual([
      { ...available, unitSalePriceToman: 60_000, quantity: 1, maxQuantity: 1 },
      outOfStock,
    ]);
    expect(result).toMatchObject({ removed: 1, unavailable: true });
  });

  it('rejects incomplete or mismatched responses rather than removing selections', () => {
    expect(reconcileCartReview([item('silver')], { lines: [] })).toBeNull();
    expect(reconcileCartReview([item('silver')], { lines: [item('wrong')] })).toBeNull();
  });
});
