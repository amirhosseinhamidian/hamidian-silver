import type { components } from '@hamidian/contracts';
import { formatTomanPrice } from './presentation';

type Condition = components['schemas']['CatalogCampaignOfferDto']['conditions'][number];

const labels: Record<Condition, string> = {
  COUPON: 'نیاز به کد تخفیف',
  CUSTOMER: 'ویژهٔ مشتریان واجد شرایط',
  MINIMUM: 'حداقل مبلغ خرید',
  ORDER_AMOUNT: 'تخفیف روی مبلغ سفارش',
  BUNDLE: 'ویژهٔ خرید بستهٔ ترکیبی',
  SHIPPING: 'ارسال رایگان با شرایط کمپین',
};

export function catalogOfferConditionLabel(condition: Condition, minimumToman: number | null) {
  return condition === 'MINIMUM' && minimumToman !== null
    ? `حداقل خرید ${formatTomanPrice(minimumToman)}`
    : labels[condition];
}
