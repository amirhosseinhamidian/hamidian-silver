import {
  chooseOfferCombination,
  offerCombinationLimitMessage,
  type BasketOffer,
  type BasketOfferLine,
} from './promotion-combinations';

const product = (lineId: string, quantity = 1, unitSalePriceToman = 1_000): BasketOfferLine => ({
  lineId,
  variantId: lineId,
  productId: lineId,
  categoryIds: [],
  quantity,
  unitSalePriceToman,
  campaignBasePriceToman: unitSalePriceToman,
});

function offer(
  campaignId: string,
  lines: BasketOfferLine[],
  input: Partial<BasketOffer> = {},
): BasketOffer {
  return {
    campaignId,
    name: campaignId,
    version: 1,
    budgetRemainingToman: 10_000,
    kind: 'PERCENT',
    value: 2_000,
    minSubtotalToman: 0,
    maxDiscountToman: 10_000,
    maxDiscountBps: 5_000,
    bundleProductIds: [],
    couponCode: null,
    priority: 0,
    remainingToman: 10_000,
    eligible: new Map(
      lines.map(({ lineId, quantity }) => [lineId, { quotaId: null, quantity, limits: [] }]),
    ),
    ...input,
  };
}

it('finds the best non-overlapping assignments even when the strongest whole-cart offer loses', () => {
  const basket = [product('ring', 2), product('chain')];
  const [ring, chain] = basket;
  const automatic = offer('automatic', basket, { priority: 100 });
  const coupon = offer('coupon', [ring], { value: 4_000, couponCode: 'CODE' });
  const result = chooseOfferCombination([coupon, automatic], basket, 0, 'CODE');
  expect(result).toMatchObject({
    couponStatus: 'APPLIED',
    merchandiseDiscountToman: 1_000,
    ordinaryItems: [],
    offers: [
      { campaignId: 'automatic', items: [{ variantId: 'chain', quantity: 1, discountToman: 200 }] },
      { campaignId: 'coupon', items: [{ variantId: 'ring', quantity: 2, discountToman: 800 }] },
    ],
  });
  expect(chooseOfferCombination([automatic, coupon], [...basket].reverse(), 0, 'CODE')).toEqual(
    result,
  );
  expect(
    chooseOfferCombination([automatic, { ...coupon, value: 1_000 }], basket, 0, 'CODE')
      .couponStatus,
  ).toBe('BETTER_OFFER');
  expect(chooseOfferCombination([automatic, coupon], [chain, ring], 0, 'OTHER').couponStatus).toBe(
    'UNAVAILABLE',
  );
});

it('assigns different units on one line to different offers and keeps excess at ordinary price', () => {
  const ring = product('ring', 3);
  const scarce = (id: string, value: number) =>
    offer(id, [ring], {
      value,
      eligible: new Map([
        ['ring', { quotaId: id, quantity: ring.quantity, limits: [{ key: id, limit: 1 }] }],
      ]),
    });
  const price = chooseOfferCombination(
    [scarce('first', 4_000), scarce('second', 3_000)],
    [ring],
    0,
    null,
  );
  expect(price).toMatchObject({
    merchandiseDiscountToman: 700,
    quotaLimited: true,
    offers: [
      { items: [{ quantity: 1, quotaId: 'first' }] },
      { items: [{ quantity: 1, quotaId: 'second' }] },
    ],
    ordinaryItems: [
      { variantId: 'ring', quantity: 1, unitRegularToman: 1_000, quotaLimited: true },
    ],
  });
});

it('keeps the second 3,950,000 toman unit at the ordinary price when only one 10% quota remains', () => {
  const ring = product('azar', 2, 3_950_000);
  const rule = offer('festival', [ring], {
    value: 1_000,
    budgetRemainingToman: 2_000_000,
    maxDiscountToman: 2_000_000,
    remainingToman: 2_000_000,
    eligible: new Map([
      ['azar', { quotaId: 'q1', quantity: 2, limits: [{ key: 'q1', limit: 1 }] }],
    ]),
  });
  const plan = chooseOfferCombination([rule], [ring], 0, null);
  expect(plan).toMatchObject({
    merchandiseDiscountToman: 395_000,
    quotaLimited: true,
    offers: [{ items: [{ variantId: 'azar', quantity: 1, discountToman: 395_000 }] }],
    ordinaryItems: [{ variantId: 'azar', quantity: 1, unitRegularToman: 3_950_000 }],
  });
  expect(ring.quantity * ring.unitSalePriceToman - plan.merchandiseDiscountToman).toBe(7_505_000);
});

it('uses priority and identity only to break ties with equal benefit', () => {
  const ring = product('ring');
  const lowerId = offer('a', [ring]);
  const priority = offer('b', [ring], { priority: 10 });
  expect(chooseOfferCombination([lowerId, priority], [ring], 0, null).offers[0].campaignId).toBe(
    'b',
  );
  expect(
    chooseOfferCombination([{ ...priority, value: 1_000 }, lowerId], [ring], 0, null).offers[0]
      .campaignId,
  ).toBe('a');
  expect(
    chooseOfferCombination([{ ...priority, priority: 0 }, lowerId], [ring], 0, null).offers[0]
      .campaignId,
  ).toBe('a');
});

it('considers all variants of a shared quota and leaves the lower-value remainder for explicit consent', () => {
  const first = product('a', 1, 1_000);
  const second = { ...product('b', 1, 2_000), productId: first.productId };
  const rule = offer('shared', [first, second], {
    eligible: new Map(
      [first, second].map(({ lineId, quantity }) => [
        lineId,
        { quotaId: 'shared', quantity, limits: [{ key: 'shared', limit: 1 }] },
      ]),
    ),
  });
  expect(chooseOfferCombination([rule], [first, second], 0, null)).toMatchObject({
    merchandiseDiscountToman: 400,
    offers: [{ items: [{ lineId: 'b' }] }],
    ordinaryItems: [{ lineId: 'a', quotaLimited: true }],
  });
});

it('applies free shipping once and combines it only when expressly allowed', () => {
  const ring = product('ring');
  const discount = offer('product', [ring]);
  const shipping = offer('shipping', [ring], { kind: 'FREE_SHIPPING' });
  const shipping2 = { ...shipping, campaignId: 'shipping-alt', priority: -1 };
  const standalone = chooseOfferCombination([discount, shipping], [ring], 300, null);
  expect(standalone.offers.map(({ campaignId }) => campaignId)).toEqual(['shipping']);
  const policy = {
    scopeMode: 'DYNAMIC' as const,
    fixedProductIds: [],
    limitBudget: true,
    limitOrderAmount: true,
    limitOrderPercent: true,
    maxUsesPerCustomer: null,
    specialPrices: [],
    combineWithMerchandise: true,
  };
  const combined = chooseOfferCombination(
    [discount, { ...shipping, policy }, shipping2],
    [ring],
    300,
    null,
  );
  expect(combined).toMatchObject({ merchandiseDiscountToman: 200, shippingDiscountToman: 300 });
  expect(combined.offers.map(({ campaignId }) => campaignId)).toEqual(['product', 'shipping']);
});

it('keeps bundles whole and apportions the exact remainder by stable line identity', () => {
  const basket = [product('c'), product('a'), product('b')];
  const bundle = offer('bundle', basket, {
    kind: 'BUNDLE',
    value: 1_000,
    bundleProductIds: ['a', 'b', 'c'],
  });
  const compete = offer('compete', [basket[1]], { value: 5_000 });
  const result = chooseOfferCombination([compete, bundle], basket, 0, null);
  expect(result.merchandiseDiscountToman).toBe(1_000);
  expect(result.offers[0].items.map(({ discountToman }) => discountToman)).toEqual([334, 333, 333]);
  expect(chooseOfferCombination([bundle], basket.slice(1), 0, null).offers).toEqual([]);
});

it('fails closed at the search bound and supports large disjoint percentage offers', () => {
  const basket = Array.from({ length: 10 }, (_, index) => product(String(index), 20));
  const first = offer('first', basket);
  expect(chooseOfferCombination([first], basket, 0, null).merchandiseDiscountToman).toBe(10_000);
  expect(() => chooseOfferCombination([first, offer('second', basket)], basket, 0, null)).toThrow(
    offerCombinationLimitMessage,
  );
});
