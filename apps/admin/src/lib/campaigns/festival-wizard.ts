import { campaignsPath } from './campaign-routes';

export const festivalSteps = [
  { id: 'basics', label: 'اطلاعات و زمان‌بندی' },
  { id: 'products', label: 'محصولات و مجموعه' },
  { id: 'promotion', label: 'شرایط فروش' },
  { id: 'theme', label: 'تم جشنواره' },
  { id: 'landing', label: 'طراحی لندینگ' },
  { id: 'placements', label: 'جایگاه‌های نمایش' },
  { id: 'marketing', label: 'بازاریابی اختیاری' },
  { id: 'review', label: 'بازبینی و انتشار' },
] as const;

export type FestivalStep = (typeof festivalSteps)[number]['id'];
export type FestivalActivityContext = {
  id: string;
  name: string;
  startsTehran: string;
  endsTehran: string;
};

export function festivalStep(value: string | null | undefined): FestivalStep | undefined {
  if (value === 'preview') return 'review';
  return festivalSteps.find(({ id }) => id === value)?.id;
}

export function festivalStepHref(
  id: string,
  step: FestivalStep,
  listQuery?: Record<string, string>,
) {
  return campaignsPath('festivals', { ...listQuery, id, step });
}

export function suggestedFestivalSlug(name: string, suffix: string) {
  const words = name
    .normalize('NFKD')
    .replace(/\p{Mark}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64 - suffix.length - 1)
    .replace(/-+$/g, '');
  return `${words || 'festival'}-${suffix}`;
}
