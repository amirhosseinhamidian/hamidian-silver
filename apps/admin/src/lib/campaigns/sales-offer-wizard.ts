import type { CampaignDetail } from './campaign-model';
import { campaignsPath } from './campaign-routes';

export const salesOfferSteps = [
  { id: 'basics', label: 'اطلاعات و زمان‌بندی' },
  { id: 'products', label: 'انتخاب محصولات' },
  { id: 'budget', label: 'بودجه و مخاطبان' },
  { id: 'promotion', label: 'قانون تخفیف و قیمت' },
  { id: 'quota', label: 'سهمیه و پیش‌نمایش قیمت' },
  { id: 'review', label: 'بازبینی و انتشار' },
] as const;

export type SalesOfferStep = (typeof salesOfferSteps)[number]['id'];
export type SalesOfferDraftStep = Extract<SalesOfferStep, 'basics' | 'products' | 'budget'>;
export type SalesOfferScopeMode = NonNullable<CampaignDetail['salesScopeMode']>;
export type SalesOfferTarget = '' | 'all' | 'products' | 'categories';

export const salesOfferProductSelectionLimit = 250;

export const salesOfferScopeOptions = [
  { value: 'FIXED', label: 'ثابت بر اساس محصولات فعلی' },
  { value: 'DYNAMIC', label: 'پویا بر اساس محدودهٔ پیشنهاد' },
] as const;

export function salesOfferStep(value: string | null | undefined) {
  return salesOfferSteps.find(({ id }) => id === value)?.id;
}

export function salesOfferStepHref(
  id: string,
  step?: SalesOfferStep,
  listQuery?: Record<string, string>,
  festivalId?: string,
) {
  if (festivalId)
    return campaignsPath('festivals', {
      ...listQuery,
      id: festivalId,
      step: 'promotion',
      activity: id,
      offerStep: step,
    });
  return campaignsPath('sales', { ...listQuery, id, step });
}

export function hasSalesOfferSelection(campaign: CampaignDetail) {
  return (
    campaign.allProducts || campaign.productSlugs.length > 0 || campaign.categorySlugs.length > 0
  );
}
