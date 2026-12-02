import type { components } from '@hamidian/contracts';
import {
  calendarDayMilliseconds,
  readCalendarValue,
  todayInTehran,
} from '@/lib/presentation/dual-calendar';
import { walletCsv, walletOperationLabels } from './wallet-operations';

export type LoyaltyReport = components['schemas']['WalletLoyaltyReportDto'];
export type LoyaltyTransaction = components['schemas']['WalletLoyaltyTransactionDto'];

export const loyaltyReportPath = '/reward-policies/loyalty-report';
export const loyaltyMaxPage = 10_000;
export const loyaltyMaxDays = 366;
export const loyaltyPeriodError = 'بازهٔ معتبر تا ۳۶۶ روز، با تاریخ آغاز و پایان، انتخاب کنید.';
export const loyaltySourceLabels = { PURCHASE: 'پاداش خرید', REFERRAL: 'معرفی دوستان' } as const;
export const loyaltyKindLabels = {
  GRANT: walletOperationLabels.GRANT,
  CAPTURE: walletOperationLabels.CAPTURE,
  EXPIRE: walletOperationLabels.EXPIRE,
  REVERSE_CAPTURE: walletOperationLabels.REVERSE_CAPTURE,
} as const;

type LoyaltyFilterInput = Partial<
  Record<'from' | 'to' | 'source' | 'kind' | 'page', string | string[]>
>;

export function loyaltyFilters(input: LoyaltyFilterInput, now = new Date()) {
  const start = typeof input.from === 'string' ? readCalendarValue(input.from, 'date') : null;
  const end = typeof input.to === 'string' ? readCalendarValue(input.to, 'date') : null;
  const lastDay = end?.day ?? todayInTehran(now);
  const firstDay = start?.day ?? lastDay - 29 * calendarDayMilliseconds;
  const page = typeof input.page === 'string' ? Number(input.page) : 1;
  return {
    from: new Date(firstDay).toISOString().slice(0, 10),
    to: new Date(lastDay).toISOString().slice(0, 10),
    invalidPeriod:
      (input.from !== undefined && !start) ||
      (input.to !== undefined && !end) ||
      firstDay > lastDay ||
      lastDay - firstDay >= loyaltyMaxDays * calendarDayMilliseconds,
    source:
      typeof input.source === 'string' && Object.hasOwn(loyaltySourceLabels, input.source)
        ? (input.source as LoyaltyTransaction['sources'][number])
        : undefined,
    kind:
      typeof input.kind === 'string' && Object.hasOwn(loyaltyKindLabels, input.kind)
        ? (input.kind as LoyaltyTransaction['kind'])
        : undefined,
    page: Number.isInteger(page) && page >= 1 && page <= loyaltyMaxPage ? page : 1,
  };
}

export type LoyaltyFilters = ReturnType<typeof loyaltyFilters>;

export function loyaltyReportQuery({ from, to, source, kind, page }: LoyaltyFilters) {
  return new URLSearchParams({
    from,
    to,
    ...(source ? { source } : {}),
    ...(kind ? { kind } : {}),
    page: String(page),
  });
}

const civilDayFormatter = new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
  year: 'numeric',
  month: 'short',
  day: 'numeric',
  timeZone: 'UTC',
});

const shortDayFormatter = new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
  month: 'numeric',
  day: 'numeric',
  timeZone: 'UTC',
});

export function formatLoyaltyDay(day: string, withYear = true) {
  return (withYear ? civilDayFormatter : shortDayFormatter).format(new Date(`${day}T00:00:00Z`));
}

export function loyaltyReportCsv(items: readonly LoyaltyTransaction[], canReadOrders: boolean) {
  return walletCsv(
    [
      'زمان ثبت (UTC)',
      'نوع تراکنش',
      'منبع اعتبار',
      'مبلغ (تومان)',
      ...(canReadOrders ? ['شماره سفارش', 'شناسه سفارش'] : []),
      'شناسه ثبت در دفتر',
      'تعداد گردش‌ها',
      'دلیل ثبت‌شده',
    ],
    items.map((item) => [
      item.recordedAt,
      loyaltyKindLabels[item.kind],
      item.sources.map((source) => loyaltySourceLabels[source]).join(' / '),
      item.amountToman,
      ...(canReadOrders
        ? [
            item.orders.map(({ number }) => number).join(' / '),
            item.orders.map(({ id }) => id).join(' / '),
          ]
        : []),
      item.id,
      item.movementCount,
      item.reason ?? '',
    ]),
  );
}
