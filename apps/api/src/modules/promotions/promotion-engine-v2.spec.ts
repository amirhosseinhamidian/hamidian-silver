import {
  calculateV2Promotion,
  chooseV2Promotion,
  type V2PromotionCandidate,
} from './promotion-engine-v2';

const line = {
  productId: 'ring',
  variantId: 'small',
  categoryIds: [],
  quantity: 1,
  unitSalePriceToman: 4_500_000,
  campaignBasePriceToman: 5_000_000,
};
const rule = {
  kind: 'PERCENT' as const,
  value: 2_000,
  minSubtotalToman: 0,
  maxDiscountToman: 5_000_000,
  maxDiscountBps: 5_000,
  bundleProductIds: [],
};
const campaign = {
  allProducts: true,
  productIds: [],
  categoryIds: [],
  audience: 'ALL_CUSTOMERS' as const,
};
const context = { shippingToman: 150_000, hasPaidOrder: false, coupon: 'CODE' };

it('charges only the improvement over the ordinary price and ignores invalid or equal bases', () => {
  expect(calculateV2Promotion(rule, [line], 0, 5_000_000)).toMatchObject({
    merchandiseDiscountToman: 500_000,
  });
  expect(calculateV2Promotion({ ...rule, value: 1_000 }, [line], 0, 5_000_000)).toBeNull();
  expect(
    calculateV2Promotion(rule, [{ ...line, campaignBasePriceToman: null }], 0, 5_000_000),
  ).toBeNull();
  expect(
    calculateV2Promotion(rule, [{ ...line, unitSalePriceToman: 5_500_000 }], 0, 5_000_000),
  ).toBeNull();
  expect(
    calculateV2Promotion({ ...rule, value: 5_000, maxDiscountBps: 1_000 }, [line], 0, 5_000_000),
  ).toMatchObject({ merchandiseDiscountToman: 450_000 });
  const inexpensive = { ...line, unitSalePriceToman: 100, campaignBasePriceToman: 100 };
  expect(
    calculateV2Promotion(
      { ...rule, value: 10_000, maxDiscountBps: 9_000 },
      [inexpensive],
      0,
      5_000_000,
    ),
  ).toMatchObject({ merchandiseDiscountToman: 50 });
});

it('keeps a fixed reduction at order level and grants an advertised unit price only in full', () => {
  const fixed = { ...rule, kind: 'FIXED' as const, value: 1_500_000 };
  expect(calculateV2Promotion(fixed, [{ ...line, quantity: 2 }], 0, 5_000_000)).toMatchObject({
    merchandiseDiscountToman: 500_000,
  });
  expect(
    calculateV2Promotion(
      { ...fixed, kind: 'THRESHOLD', minSubtotalToman: 4_500_001 },
      [line],
      0,
      5_000_000,
    ),
  ).toBeNull();
  const special = { ...rule, kind: 'FIXED_PRICE' as const, value: 4_000_000 };
  const policy = {
    scopeMode: 'DYNAMIC' as const,
    fixedProductIds: [],
    limitBudget: true,
    limitOrderAmount: true,
    limitOrderPercent: true,
    maxUsesPerCustomer: null,
    specialPrices: [
      { productId: line.productId, variantId: line.variantId, priceToman: 4_000_000 },
    ],
  };
  expect(
    calculateV2Promotion(special, [{ ...line, campaignBasePriceToman: null }], 0, 500_000, policy),
  ).toMatchObject({ merchandiseDiscountToman: 500_000 });
  expect(calculateV2Promotion(special, [line], 0, 499_999, policy)).toBeNull();
  expect(
    calculateV2Promotion(special, [line], 0, 5_000_000, { ...policy, specialPrices: [] }),
  ).toBeNull();
  expect(
    calculateV2Promotion(special, [line], 0, 5_000_000, {
      ...policy,
      limitBudget: false,
      limitOrderAmount: false,
      limitOrderPercent: false,
      specialPrices: [{ ...policy.specialPrices[0], priceToman: 2_249_999 }],
    }),
  ).toBeNull();
});

it('uses only complete bundle components and covers shipping without reducing the promised amount', () => {
  const chain = {
    ...line,
    productId: 'chain',
    unitSalePriceToman: 1_000,
    campaignBasePriceToman: 1_000,
  };
  const ring = { ...line, unitSalePriceToman: 500, campaignBasePriceToman: 500, quantity: 2 };
  const bundle = {
    ...rule,
    kind: 'BUNDLE' as const,
    value: 2_000,
    bundleProductIds: ['ring', 'chain'],
  };
  expect(calculateV2Promotion(bundle, [ring], 0, 5_000_000)).toBeNull();
  expect(
    calculateV2Promotion(bundle, [ring, { ...chain, productId: 'other' }, chain], 0, 5_000_000),
  ).toEqual({
    eligibleSubtotalToman: 1_500,
    merchandiseDiscountToman: 750,
    shippingDiscountToman: 0,
  });
  const free = { ...rule, kind: 'FREE_SHIPPING' as const, value: 0 };
  expect(calculateV2Promotion(free, [line], 150_000, 150_000)).toMatchObject({
    merchandiseDiscountToman: 0,
    shippingDiscountToman: 150_000,
  });
  expect(calculateV2Promotion(free, [line], 150_000, 149_999)).toBeNull();
});

it('compares valid automatic and coupon offers by savings, then by priority and stable identity', () => {
  const candidate: V2PromotionCandidate = {
    ...rule,
    campaign,
    campaignId: 'automatic',
    couponCode: null,
    priority: 100,
    remainingToman: 5_000_000,
  };
  const coupon = {
    ...candidate,
    campaignId: 'coupon',
    value: 2_500,
    couponCode: 'CODE',
    priority: 1,
  };
  expect(chooseV2Promotion([candidate, coupon], [line], context)?.campaignId).toBe('coupon');
  expect(
    chooseV2Promotion([coupon, candidate], [line], { ...context, coupon: 'OTHER' })?.campaignId,
  ).toBe('automatic');
  expect(
    chooseV2Promotion([coupon, { ...candidate, value: 2_500 }], [line], context)?.campaignId,
  ).toBe('automatic');
  expect(
    chooseV2Promotion([candidate, { ...candidate, campaignId: 'a' }], [line], context)?.campaignId,
  ).toBe('a');
  expect(chooseV2Promotion([{ ...candidate, value: 1_000 }], [line], context)).toBeNull();
});
