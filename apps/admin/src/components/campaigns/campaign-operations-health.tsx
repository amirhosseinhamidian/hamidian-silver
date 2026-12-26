'use client';

import type { components } from '@hamidian/contracts';
import Link from 'next/link';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Select } from '@/components/ui/select';
import {
  campaignsPath,
  festivalManagementPath,
  salesCampaignManagementPath,
  type CampaignListView,
} from '@/lib/campaigns/campaign-routes';
import { formatAdminDateTime, formatAdminInteger } from '@/lib/presentation/formatters';

type Snapshot = components['schemas']['CampaignOperationsHealthDto'];
type Signal = Snapshot['alerts'][number];
const refreshMs = 90_000;
const staleMs = refreshMs * 2;
const preferenceKey = 'campaign-health-thresholds';
const defaultPreference = '20/80';
const quotaOptions = ['10', '15', '20', '25', '30', '40', '50'];
const budgetOptions = ['60', '70', '80', '85', '90', '95'];
const labels = {
  RECONCILIATION: 'نیازمند تطبیق پرداخت',
  OVERDUE_RESERVATION: 'رزرو گذشته از مهلت',
  RECEIPT_REVIEW: 'رسید در انتظار بررسی',
  RECEIPT_REJECTED: 'رسید ردشده',
  PAYMENT_FAILED: 'پرداخت ناموفق',
  PUBLICATION: 'نیاز به بررسی انتشار',
  MISSING_MEDIA: 'رسانهٔ جشنواره در دسترس نیست',
  INVALID_PRICE: 'قیمت عادی محصول سهمیه‌دار نامعتبر است',
  INVALID_SPECIAL_PRICE: 'قیمت ویژه با قیمت فعلی محصول سازگار نیست',
  STOCK_SHORTFALL: 'کسری موجودی نسبت به ماندهٔ سهمیه',
  QUOTA_EXHAUSTED: 'سهمیه تمام شده است',
  QUOTA_LOW: 'سهمیه رو به اتمام است',
  BUDGET_EXHAUSTED: 'سقف بودجهٔ تخفیف درگیر شده است',
  BUDGET_LOW: 'تعهدها به سقف بودجهٔ تخفیف نزدیک‌اند',
  ENDING_SOON: 'تا یک روز مانده به پایان فعالیت',
} satisfies Record<Signal['code'], string>;
const severity = {
  CRITICAL: { label: 'بحرانی', tone: 'danger' },
  BUSINESS: { label: 'تجاری', tone: 'warning' },
  INFO: { label: 'اطلاعی', tone: 'info' },
} as const;
const orderCodes: readonly Signal['code'][] = [
  'RECONCILIATION',
  'OVERDUE_RESERVATION',
  'RECEIPT_REVIEW',
  'RECEIPT_REJECTED',
  'PAYMENT_FAILED',
];

function readPreference() {
  try {
    const saved = window.localStorage.getItem(preferenceKey);
    const [quota, budget] = (saved ?? '').split('/');
    if (saved && quotaOptions.includes(quota) && budgetOptions.includes(budget)) return saved;
  } catch {
    /* Optional browser storage. */
  }
  return defaultPreference;
}

function subscribePreference(listener: () => void) {
  window.addEventListener(preferenceKey, listener);
  window.addEventListener('storage', listener);
  return () => {
    window.removeEventListener(preferenceKey, listener);
    window.removeEventListener('storage', listener);
  };
}

function percentOptions(values: string[]) {
  return values.map((value) => ({ value, label: `${formatAdminInteger(Number(value))}٪` }));
}

export function CampaignOperationsHealth({
  campaignId,
  managed,
  section,
  listQuery,
  orderSort,
  canReadFinance,
}: {
  campaignId: string;
  managed?: 'festival' | 'sales';
  section?: CampaignListView;
  listQuery?: Readonly<Record<string, string>>;
  orderSort?: 'newest' | 'oldest';
  canReadFinance: boolean;
}) {
  const preference = useSyncExternalStore(
    subscribePreference,
    readPreference,
    () => defaultPreference,
  );
  const [temporaryPreference, setTemporaryPreference] = useState<string>();
  const [quotaPercent, budgetPercent] = (temporaryPreference ?? preference).split('/');
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<'failed' | 'forbidden'>();
  const [old, setOld] = useState(false);
  const manual = useRef<() => void>(() => {});

  useEffect(() => {
    let disposed = false;
    let accessLost = false;
    let controller: AbortController | null = null;
    let lastSuccess = 0;
    let next = 0;
    const query = new URLSearchParams({ quotaPercent, budgetPercent });
    async function refresh() {
      if (disposed || accessLost || controller) return;
      controller = new AbortController();
      const timeout = window.setTimeout(() => controller?.abort(), 12_000);
      setBusy(true);
      try {
        const response = await fetch(`/api/campaigns/${campaignId}/operations/health?${query}`, {
          cache: 'no-store',
          signal: controller.signal,
        });
        if (disposed) return;
        if (response.status === 401 || response.status === 403) {
          accessLost = true;
          setSnapshot(undefined);
          setError('forbidden');
          return;
        }
        if (!response.ok) throw new Error('Campaign health unavailable');
        const data = (await response.json()) as Snapshot;
        if (disposed) return;
        if (!Array.isArray(data?.alerts) || !Number.isFinite(Date.parse(data.checkedAt)))
          throw new Error('Invalid campaign health');
        lastSuccess = Date.now();
        next = lastSuccess + refreshMs;
        setSnapshot(data);
        setError(undefined);
        setOld(false);
      } catch {
        if (!disposed) {
          next = Date.now() + staleMs;
          setError('failed');
        }
      } finally {
        window.clearTimeout(timeout);
        controller = null;
        if (!disposed) setBusy(false);
      }
    }

    function tick() {
      if (document.visibilityState !== 'visible') return;
      const now = Date.now();
      if (lastSuccess && now - lastSuccess >= staleMs) setOld(true);
      if (now >= next) void refresh();
    }

    manual.current = () => void refresh();
    const first = window.setTimeout(tick, 0);
    const timer = window.setInterval(tick, 15_000);
    document.addEventListener('visibilitychange', tick);
    return () => {
      disposed = true;
      controller?.abort();
      window.clearTimeout(first);
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [campaignId, quotaPercent, budgetPercent]);

  function saveThreshold(quota: string, budget: string) {
    const value = `${quota}/${budget}`;
    try {
      window.localStorage.setItem(preferenceKey, value);
      setTemporaryPreference(undefined);
      window.dispatchEvent(new Event(preferenceKey));
    } catch {
      setTemporaryPreference(value);
    }
  }

  const path = (step: string, extras?: Record<string, string>) => {
    const query = { ...listQuery, step, ...extras };
    if (managed === 'festival') return festivalManagementPath(campaignId, query);
    if (managed === 'sales') return salesCampaignManagementPath(campaignId, query);
    return campaignsPath(section, { id: campaignId, ...query });
  };
  function action({ code, offerId }: Signal) {
    if (orderCodes.includes(code))
      return {
        href: `${path(managed === 'festival' ? 'orders' : 'operations', { orderState: code, ...(orderSort === 'oldest' ? { orderSort } : {}) })}#campaign-orders`,
        label: 'مشاهدهٔ سفارش‌های مرتبط',
      };
    if (code === 'PUBLICATION' || code === 'ENDING_SOON')
      return { href: path('review'), label: 'مشاهدهٔ وضعیت و تاریخچه' };
    if (code === 'MISSING_MEDIA') return { href: path('landing'), label: 'بررسی طراحی و رسانه' };
    const budget = code === 'BUDGET_LOW' || code === 'BUDGET_EXHAUSTED';
    const href = budget
      ? `${offerId ? salesCampaignManagementPath(offerId, { step: 'operations' }) : path('operations')}#campaign-budget`
      : offerId && managed === 'festival'
        ? path('promotion', { activity: offerId, offerStep: 'quota' })
        : path('promotion');
    return { href, label: budget ? 'بررسی بودجهٔ پیشنهاد' : 'بررسی قیمت و سهمیه' };
  }

  const stale = snapshot && (old || error === 'failed');
  const signals = snapshot?.alerts.filter(
    ({ code }) => canReadFinance || (code !== 'BUDGET_LOW' && code !== 'BUDGET_EXHAUSTED'),
  );
  return (
    <Card
      title="هشدارهای عملیاتی"
      action={
        <Button
          size="sm"
          variant="outline"
          loading={busy}
          disabled={error === 'forbidden'}
          onClick={() => manual.current()}
        >
          به‌روزرسانی هشدارها
        </Button>
      }
    >
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2 text-sm" role="status">
          {snapshot && (
            <>
              آخرین دریافت موفق{' '}
              <time dateTime={snapshot.checkedAt}>{formatAdminDateTime(snapshot.checkedAt)}</time>
            </>
          )}
          {stale && <Badge tone="warning">دادهٔ کهنه</Badge>}
          {busy && !snapshot && 'در حال دریافت هشدارها…'}
        </div>
        {error === 'forbidden' && (
          <Alert tone="danger">دسترسی خواندن هشدارهای این فعالیت در دسترس نیست.</Alert>
        )}
        {error === 'failed' && (
          <Alert tone="danger">
            {snapshot
              ? 'به‌روزرسانی هشدارها ناموفق بود. آخرین پاسخ موفق نمایش داده می‌شود.'
              : 'دریافت هشدارها ممکن نشد. دوباره به‌روزرسانی کنید.'}
          </Alert>
        )}
        {snapshot &&
          (signals?.length ? (
            <ul
              className="divide-y divide-[var(--admin-color-border)]"
              aria-label="هشدارهای اولویت‌دار فعالیت"
            >
              {signals.map((signal) => {
                const { code, count, eventAt } = signal;
                const { href, label } = action(signal);
                return (
                  <li
                    key={code}
                    className="flex flex-wrap items-baseline justify-between gap-2 py-2 text-sm"
                  >
                    <div className="flex min-w-0 flex-wrap items-baseline gap-2">
                      <Badge tone={severity[signal.severity].tone}>
                        {severity[signal.severity].label}
                      </Badge>
                      <span className="font-semibold">
                        {labels[code]}
                        {code !== 'ENDING_SOON' && ` · ${formatAdminInteger(count)}`}
                      </span>
                      <time
                        className="text-xs text-[var(--admin-color-muted)]"
                        dateTime={eventAt ?? snapshot.checkedAt}
                      >
                        {code === 'ENDING_SOON' ? 'پایان ' : eventAt ? 'ثبت ' : 'بررسی '}
                        {formatAdminDateTime(eventAt ?? snapshot.checkedAt)}
                      </time>
                    </div>
                    <Link href={href} className="underline">
                      {label}
                    </Link>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="text-sm">هشدار بازی در آخرین بررسی پیدا نشد.</p>
          ))}
        {snapshot && (
          <details className="text-sm">
            <summary className="w-fit cursor-pointer font-semibold">
              آستانه‌های هشدار در این مرورگر
            </summary>
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              <label className="grid gap-1">
                آستانهٔ ماندهٔ سهمیه
                <Select
                  aria-label="آستانهٔ ماندهٔ سهمیه"
                  options={percentOptions(quotaOptions)}
                  value={quotaPercent}
                  onValueChange={(value) => saveThreshold(value, budgetPercent)}
                />
              </label>
              {canReadFinance && snapshot.canReadBudget && (
                <label className="grid gap-1">
                  آستانهٔ مصرف بودجه
                  <Select
                    aria-label="آستانهٔ مصرف بودجه"
                    options={percentOptions(budgetOptions)}
                    value={budgetPercent}
                    onValueChange={(value) => saveThreshold(quotaPercent, value)}
                  />
                </label>
              )}
            </div>
          </details>
        )}
      </div>
    </Card>
  );
}
