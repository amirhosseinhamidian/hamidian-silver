import type { BasketOfferAllocationDto } from '../promotions/dto/promotion.dto';
import type { BasketOfferLine } from '../promotions/promotion-combinations';
import { allocateCheckoutToman, returnedLineCredit } from './wallet-checkout';

type BenefitSegment = {
  quantity: number;
  directDiscountToman: number;
  allowWalletCredit: boolean;
  allowPurchaseReward: boolean;
};

export type RecordedBenefitSegment = BenefitSegment & { walletAppliedToman: number };

function walletWeight(segment: BenefitSegment, unitToman: number) {
  return segment.allowWalletCredit ? unitToman * segment.quantity - segment.directDiscountToman : 0;
}

export function checkoutBenefitSegments(
  line: BasketOfferLine,
  offers: readonly BasketOfferAllocationDto[],
  referralDiscountToman = 0,
): BenefitSegment[] | undefined {
  const merchandise = offers.flatMap((offer) =>
    offer.items
      .filter(({ lineId }) => lineId === line.lineId)
      .map((item) => ({
        quantity: item.quantity,
        directDiscountToman: item.discountToman,
        allowWalletCredit: offer.allowWalletCredit !== false,
        allowPurchaseReward: offer.allowPurchaseReward !== false,
      })),
  );
  const shipping = offers.find(
    (offer) =>
      (offer.allowWalletCredit === false || offer.allowPurchaseReward === false) &&
      offer.shippingQualifiers?.some(({ lineId }) => lineId === line.lineId),
  );
  if (
    !shipping &&
    merchandise.every(
      ({ allowWalletCredit, allowPurchaseReward }) => allowWalletCredit && allowPurchaseReward,
    )
  )
    return undefined;

  const ordinaryUnits = line.quantity - merchandise.reduce((sum, item) => sum + item.quantity, 0);
  if (ordinaryUnits > 0) {
    merchandise.push({
      quantity: ordinaryUnits,
      directDiscountToman: 0,
      allowWalletCredit: true,
      allowPurchaseReward: true,
    });
  }
  // Match the frozen offer order used by returns. Shipping qualifiers occupy the first units.
  let shippingUnits =
    shipping?.shippingQualifiers?.find(({ lineId }) => lineId === line.lineId)?.quantity ?? 0;
  const segments = merchandise.flatMap((segment) => {
    const qualified = Math.min(shippingUnits, segment.quantity);
    if (!qualified) return [segment];
    shippingUnits -= qualified;
    const discount = returnedLineCredit(
      segment.directDiscountToman,
      segment.quantity,
      0,
      qualified,
    );
    const first = {
      quantity: qualified,
      directDiscountToman: discount,
      allowWalletCredit: segment.allowWalletCredit && shipping?.allowWalletCredit !== false,
      allowPurchaseReward: segment.allowPurchaseReward && shipping?.allowPurchaseReward !== false,
    };
    return qualified === segment.quantity
      ? [first]
      : [
          first,
          {
            ...segment,
            quantity: segment.quantity - qualified,
            directDiscountToman: segment.directDiscountToman - discount,
          },
        ];
  });
  const referralShares = allocateCheckoutToman(
    referralDiscountToman,
    segments.map(
      ({ quantity, directDiscountToman }) =>
        line.unitSalePriceToman * quantity - directDiscountToman,
    ),
  );
  return segments.map((segment, index) => ({
    ...segment,
    directDiscountToman: segment.directDiscountToman + referralShares[index],
  }));
}

export function checkoutWalletExclusion(segments: BenefitSegment[] | undefined, unitToman: number) {
  return (segments ?? []).reduce(
    (sum, segment) =>
      sum +
      (segment.allowWalletCredit ? 0 : segment.quantity * unitToman - segment.directDiscountToman),
    0,
  );
}

export function recordCheckoutBenefitSegments(
  segments: BenefitSegment[],
  unitToman: number,
  walletToman: number,
): RecordedBenefitSegment[] {
  const shares = allocateCheckoutToman(
    walletToman,
    segments.map((segment) => walletWeight(segment, unitToman)),
  );
  return segments.map((segment, index) => ({ ...segment, walletAppliedToman: shares[index] }));
}

export function segmentedWalletReturn(
  segments: readonly RecordedBenefitSegment[],
  from: number,
  quantity: number,
) {
  let offset = 0;
  return segments.reduce((sum, segment) => {
    const start = Math.max(0, Math.min(segment.quantity, from - offset));
    const end = Math.max(0, Math.min(segment.quantity, from + quantity - offset));
    offset += segment.quantity;
    return (
      sum + returnedLineCredit(segment.walletAppliedToman, segment.quantity, start, end - start)
    );
  }, 0);
}
