import type { components, paths } from '@hamidian/contracts';
import { campaignOrderLabels, isCampaignId } from '@/lib/campaigns/campaign-model';
import { csvCell, parseGrowthFilters } from './growth-report';

export type FestivalReport = components['schemas']['FestivalAnalyticsDto'];
export type FestivalReportQuery = NonNullable<
  paths['/api/v1/campaigns/{id}/analytics']['get']['parameters']['query']
>;
export type FestivalReportFilters = Required<
  Pick<FestivalReportQuery, 'from' | 'to' | 'page' | 'section' | 'sort'>
> &
  Pick<FestivalReportQuery, 'product' | 'category' | 'orderState' | 'compare' | 'sortBy'>;

type FestivalSearch = Omit<FestivalReportFilters, 'from' | 'to'> &
  Pick<FestivalReportQuery, 'from' | 'to'>;

export const festivalSortLabels = {
  count: 'تعداد',
  amount: 'ارزش',
  discount: 'تخفیف اضافهٔ کالا',
  remaining: 'ماندهٔ سهمیه',
} satisfies Record<NonNullable<FestivalReportQuery['sortBy']>, string>;

export function festivalSortOptions(section: FestivalReportFilters['section']) {
  switch (section) {
    case 'products':
    case 'variants':
    case 'categories':
      return ['count', 'amount', 'discount'] as const;
    case 'sources':
    case 'offers':
    case 'brands':
      return ['count', 'amount'] as const;
    case 'quotas':
      return ['remaining'] as const;
    default:
      return [];
  }
}

export const festivalSectionLabels: Record<FestivalReportFilters['section'], string> = {
  products: 'محصولات',
  variants: 'واریانت‌ها',
  categories: 'دسته‌بندی‌ها',
  brands: 'برندها',
  offers: 'پیشنهادهای فروش',
  sources: 'منابع ورودی',
  orders: 'سفارش‌ها',
  quotas: 'سهمیه‌ها',
  adjustments: 'مرجوعی و بازپرداخت',
};

export function parseFestivalFilters(
  values: Readonly<Record<string, string | string[] | undefined>>,
): FestivalSearch {
  const { page } = parseGrowthFilters(values);
  const read = (key: string) => {
    const value = values[key];
    return typeof value === 'string' ? value.trim() : '';
  };
  const slug = (key: string) => {
    const value = read(key);
    return value && value.length <= 220 && !value.includes('\0') ? value : undefined;
  };
  const sectionInput = read('section');
  const section = Object.hasOwn(festivalSectionLabels, sectionInput)
    ? (sectionInput as FestivalReportFilters['section'])
    : 'products';
  const sortBy = festivalSortOptions(section).find((option) => option === read('sortBy'));
  const compare = read('compare');
  const orderState = read('orderState');
  return {
    from: read('from') || undefined,
    to: read('to') || undefined,
    page: Math.min(page, 1000),
    product: slug('product'),
    category: slug('category'),
    section,
    sortBy,
    compare: isCampaignId(compare) ? compare : undefined,
    sort: read('sort') === 'asc' ? 'asc' : 'desc',
    orderState: Object.hasOwn(campaignOrderLabels, orderState)
      ? (orderState as keyof typeof campaignOrderLabels)
      : undefined,
  };
}

export function festivalReportHref(path: string, filters: FestivalSearch) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries({
    from: filters.from,
    to: filters.to,
    product: filters.product,
    category: filters.category,
    orderState: filters.orderState,
    section: filters.section === 'products' ? undefined : filters.section,
    sort: filters.sort === 'desc' ? undefined : filters.sort,
    sortBy: filters.sortBy,
    compare: filters.compare,
    page: filters.page === 1 ? undefined : String(filters.page),
  })) {
    if (value) query.set(key, value);
  }
  return query.size ? `${path}?${query}` : path;
}

type CsvCell = string | number | null;

export function festivalReportCsv(report: FestivalReport, filters: FestivalSearch, daily = false) {
  const section = daily ? 'daily' : filters.section;
  let header: string[];
  let rows: CsvCell[][];
  switch (section) {
    case 'daily':
      header = ['روز تهران', 'سفارش تأییدشده', 'وصول قطعی (تومان)', 'بازپرداخت (تومان)'];
      rows = report.daily.map((row) => [
        row.day,
        row.confirmedOrders,
        row.collectedToman,
        row.refundedToman,
      ]);
      break;
    case 'orders':
      header = [
        'شماره سفارش',
        'زمان ثبت یا پرداخت',
        'وضعیت',
        'ارزش اقلام مرتبط (تومان)',
        'ارزش کل کالاهای سفارش (تومان)',
        'وصول قطعی (تومان)',
      ];
      rows = report.orders.map((row) => [
        row.number,
        row.occurredAt,
        campaignOrderLabels[row.state],
        row.collectedToman === null ? null : (row.relatedMerchandiseToman ?? 0),
        row.wholeMerchandiseToman,
        row.collectedToman,
      ]);
      break;
    case 'adjustments':
      header = [
        'شماره سفارش',
        'زمان ثبت اصلاح',
        'رویداد',
        'تعداد اقلام مرتبط',
        'مبلغ بازپرداخت سفارش (تومان)',
      ];
      rows = report.adjustments.map((row) => [
        row.number,
        row.occurredAt,
        row.kind === 'RETURN' ? 'دریافت مرجوعی' : 'تأیید بازپرداخت',
        row.units,
        row.amountToman,
      ]);
      break;
    case 'quotas':
      header = [
        'محصول',
        'شناسه کالا (SKU)',
        'پیشنهاد فروش',
        'سقف',
        'فروش قطعی سایت',
        'فروش دستی',
        'رزرو',
        'مانده',
        'موجودی قابل فروش',
      ];
      rows = report.quotaItems.map((row) => [
        row.name,
        row.variantId ? (row.variants[0]?.sku ?? null) : null,
        row.offerName ?? null,
        row.limit,
        row.siteSold,
        row.manualSold,
        row.reserved,
        row.remaining,
        row.sellableStock,
      ]);
      break;
    default: {
      const offer = section === 'offers';
      const source = section === 'sources';
      const discount = festivalSortOptions(section).some((option) => option === 'discount');
      header = [
        'عنوان',
        ...(section === 'variants' ? ['شناسه کالا (SKU)'] : []),
        ...(offer ? ['نسخهٔ قانون'] : []),
        'سفارش تأییدشده',
        ...(!offer && !source ? ['تعداد فروخته‌شده'] : []),
        offer
          ? 'تخفیف ثبت‌شده (تومان)'
          : source
            ? 'وصول قطعی (تومان)'
            : 'ارزش کالایی قبل از تخفیف (تومان)',
        ...(discount ? ['تخفیف اضافهٔ کالا (تومان)'] : []),
      ];
      rows = report.groups.map((row) => [
        row.label,
        ...(section === 'variants' ? [row.sku ?? null] : []),
        ...(offer ? [row.key.split('/')[1] || null] : []),
        row.orders,
        ...(!offer && !source ? [row.units] : []),
        row.amountToman,
        ...(discount ? [row.extraDiscountToman ?? null] : []),
      ]);
    }
  }
  const context = {
    جشنواره: report.name,
    'از روز': report.period.from,
    'تا روز': report.period.to,
    'منطقهٔ زمانی': report.period.timezone,
    'فیلتر محصول': filters.product ?? null,
    'فیلتر دسته': filters.category ?? null,
    'فیلتر وضعیت سفارش': filters.orderState ? campaignOrderLabels[filters.orderState] : null,
  };
  const cells = [
    [...header, ...Object.keys(context)],
    ...rows.map((row) => [...row, ...Object.values(context)]),
  ];
  return `\ufeff${cells.map((row) => row.map(csvCell).join(',')).join('\r\n')}\r\n`;
}
