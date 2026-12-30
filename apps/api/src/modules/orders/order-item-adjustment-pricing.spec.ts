import { priceOrderItemAdjustment } from './order-item-adjustment-pricing';

const old = {
  id: 'old',
  variantId: 'old',
  quantity: 1,
  platingType: null,
  unitSalePriceToman: 10_000,
  unitPlatingPriceToman: 0,
  lineTotalToman: 10_000,
  walletAppliedToman: 1_000,
  campaignIdSnapshot: 'offer',
};
const retained = {
  ...old,
  id: 'kept',
  variantId: 'kept',
  unitSalePriceToman: 20_000,
  lineTotalToman: 20_000,
  walletAppliedToman: 2_000,
};
const basis = {
  shippingDiscountToman: 0,
  couponApplied: false,
  items: [
    {
      variantId: 'old',
      platingType: null,
      productId: 'a',
      categoryIds: [],
      directDiscountToman: 500,
    },
    {
      variantId: 'kept',
      platingType: null,
      productId: 'b',
      categoryIds: [],
      directDiscountToman: 1_000,
    },
  ],
};
const rule = {
  kind: 'PERCENT',
  minSubtotalToman: 0,
  maxDiscountToman: 2_000,
  maxDiscountBps: 1_000,
  eligibleProductIds: ['a', 'b'],
};
const order = {
  items: [old, retained],
  channel: 'WEBSITE' as const,
  status: 'PAID' as const,
  taxTotalToman: 0,
  referralCheckoutAttributionId: null,
  referralDiscountToman: 0,
  discountTotalToman: 1_500,
  walletAppliedToman: 3_000,
  campaignQuotaRestricted: false,
  purchaseRewardBasis: basis,
  grandTotalToman: 25_500,
  merchandiseTotalToman: 30_000,
  platingTotalToman: 0,
  priceQuote: { snapshot: { rule }, shippingDiscountToman: 0 },
};

describe('recorded order item adjustment', () => {
  it('keeps the fixed social invoice discount when a line is removed', () => {
    const socialLine = { ...old, walletAppliedToman: 0, campaignIdSnapshot: null };
    expect(
      priceOrderItemAdjustment(
        {
          ...order,
          channel: 'INSTAGRAM',
          items: [socialLine, { ...retained, walletAppliedToman: 0, campaignIdSnapshot: null }],
          priceQuote: null,
          purchaseRewardBasis: null,
          walletAppliedToman: 0,
          grandTotalToman: 28_500,
        },
        socialLine,
        null,
      ),
    ).toMatchObject({
      grandTotalToman: 18_500,
      discountTotalToman: 1_500,
      removedDiscountToman: 0,
    });
  });

  it('uses the stored discount and wallet allocations and preserves the retained reward basis', () => {
    expect(priceOrderItemAdjustment(order, old, null)).toEqual({
      grandTotalToman: 17_000,
      merchandiseTotalToman: 20_000,
      platingTotalToman: 0,
      discountTotalToman: 1_000,
      walletAppliedToman: 2_000,
      basis: { ...basis, items: [basis.items[1]] },
      removedDiscountToman: 500,
    });
    const replacement = {
      variantId: 'new',
      productId: 'c',
      categoryIds: [],
      platingType: null,
      directDiscountToman: 0,
      lineTotalToman: 10_500,
    };
    expect(priceOrderItemAdjustment(order, old, replacement)).toMatchObject({
      grandTotalToman: 27_500,
      discountTotalToman: 1_000,
      walletAppliedToman: 2_000,
      basis: { items: [basis.items[1], { variantId: 'new', directDiscountToman: 0 }] },
    });
  });

  it('requires review for a lost basket threshold, missing allocation, or affected offer quota', () => {
    expect(() =>
      priceOrderItemAdjustment(
        {
          ...order,
          priceQuote: {
            ...order.priceQuote,
            snapshot: { rule: { ...rule, minSubtotalToman: 25_000 } },
          },
        },
        old,
        null,
      ),
    ).toThrow('بررسی مالی');
    expect(() =>
      priceOrderItemAdjustment({ ...order, purchaseRewardBasis: null }, old, null),
    ).toThrow('بررسی مالی');
    expect(() =>
      priceOrderItemAdjustment(
        {
          ...order,
          campaignQuotaRestricted: true,
          priceQuote: {
            ...order.priceQuote,
            snapshot: { offerPlan: { offers: [{ items: [{ orderItemId: old.id }] }] } },
          },
        },
        old,
        null,
      ),
    ).toThrow('بررسی مالی');
    expect(() => priceOrderItemAdjustment({ ...order, taxTotalToman: 100 }, old, null)).toThrow(
      'بررسی مالی',
    );
  });
});
