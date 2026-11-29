'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button, ButtonLink } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { TableScrollRegion } from '@/components/ui/data-table';
import { DualCalendarPicker } from '@/components/ui/dual-calendar-picker';
import { Input } from '@/components/ui/form-control';
import { Select } from '@/components/ui/select';
import { formatAdminInteger, formatAdminPhone } from '@/lib/presentation/formatters';
import {
  walletCustomerName,
  walletDirectoryCsv,
  walletDirectoryPageSize,
  walletDirectoryStatusLabels,
  walletOperationsPath,
  type WalletDirectory,
  type WalletDirectoryQuery,
  type WalletDirectoryRow,
} from '@/lib/reward-policies/wallet-operations';

type Status = keyof typeof walletDirectoryStatusLabels;
const statuses = Object.entries(walletDirectoryStatusLabels) as [Status, string][];
const statusOptions = [
  { value: 'all', label: 'همهٔ وضعیت‌ها' },
  ...statuses.map(([value, label]) => ({ value, label })),
];
const sources = [
  { value: 'all', label: 'همهٔ منابع' },
  { value: 'PURCHASE', label: 'پاداش خرید' },
  { value: 'REFERRAL', label: 'پاداش معرفی' },
];

function WalletStatus({ row }: { row: WalletDirectoryRow }) {
  if (row.needsReview)
    return (
      <Badge tone="danger" dot>
        نیازمند بررسی
      </Badge>
    );
  if (row.availableToman > 0)
    return (
      <Badge tone="success" dot>
        فعال
      </Badge>
    );
  if (row.pendingToman > 0)
    return (
      <Badge tone="warning" dot>
        در انتظار
      </Badge>
    );
  if (row.reservedToman > 0)
    return (
      <Badge tone="info" dot>
        دارای رزرو
      </Badge>
    );
  return <Badge tone="neutral">بدون مانده</Badge>;
}

function exportPage(items: WalletDirectoryRow[]) {
  const url = URL.createObjectURL(
    new Blob([walletDirectoryCsv(items)], { type: 'text/csv;charset=utf-8' }),
  );
  const link = document.createElement('a');
  link.href = url;
  link.download = 'wallet-customers.csv';
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function WalletCustomerSearch({
  initial,
  selectedId,
}: {
  initial: WalletDirectory | null;
  selectedId?: string;
}) {
  const [status, setStatus] = useState<Status | 'all'>('all');
  const [formVersion, setFormVersion] = useState(0);
  const [result, setResult] = useState<WalletDirectory>();
  const [applied, setApplied] = useState<WalletDirectoryQuery>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const form = useRef<HTMLFormElement>(null);
  const inFlight = useRef<AbortController | null>(null);
  const listing = result ?? initial;
  useEffect(() => () => inFlight.current?.abort(), []);

  async function load(query: WalletDirectoryQuery) {
    const previous = inFlight.current;
    previous?.abort();
    const controller = new AbortController();
    inFlight.current = controller;
    setBusy(true);
    setError('');
    try {
      const response = await fetch('/api/reward-policies/customers/directory', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(query),
        signal: controller.signal,
      });
      if (!response.ok) throw new Error('Wallet directory failed');
      const data = (await response.json()) as WalletDirectory;
      if (
        !Array.isArray(data.items) ||
        !Number.isSafeInteger(data.total) ||
        data.page !== (query.page ?? 1)
      )
        throw new Error('Invalid wallet directory');
      if (!controller.signal.aborted) {
        setResult(data);
        setApplied(query);
      }
    } catch {
      if (!controller.signal.aborted) setError('دریافت فهرست انجام نشد. دوباره تلاش کن.');
    } finally {
      if (inFlight.current === controller) {
        inFlight.current = null;
        setBusy(false);
      }
    }
  }

  function apply(status: Status | 'all') {
    if (!form.current) return;
    const values = new FormData(form.current);
    const query = String(values.get('q') ?? '').trim();
    const source = values.get('source');
    const from = String(values.get('from') ?? '');
    const to = String(values.get('to') ?? '');
    if (query && query.length < 2) {
      setError('برای جست‌وجو حداقل دو نویسه وارد کن.');
      return;
    }
    if (from && to && from > to) {
      setError('تاریخ پایان باید برابر یا پس از تاریخ شروع باشد.');
      return;
    }
    void load({
      q: query || undefined,
      status: status === 'all' ? undefined : status,
      source: source === 'PURCHASE' || source === 'REFERRAL' ? source : undefined,
      from: from || undefined,
      to: to || undefined,
    });
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    apply(status);
  }

  function reset() {
    setFormVersion((version) => version + 1);
    setStatus('all');
    void load({});
  }

  return (
    <>
      <Card className="min-w-0 xl:col-span-2" title="جست‌وجو و فیلترهای کیف پول">
        <form key={formVersion} ref={form} onSubmit={submit} className="space-y-4">
          <div className="grid items-end gap-3 sm:grid-cols-2 xl:grid-cols-[minmax(0,1.5fr)_1fr_1fr_1fr_1fr]">
            <div className="space-y-1.5">
              <label htmlFor="wallet-customer-query" className="text-sm font-semibold">
                مشتری
              </label>
              <Input
                id="wallet-customer-query"
                name="q"
                maxLength={80}
                dir="auto"
                type="search"
                placeholder="نام، موبایل یا شناسهٔ مشتری"
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="wallet-customer-status" className="text-sm font-semibold">
                وضعیت کیف پول
              </label>
              <Select
                id="wallet-customer-status"
                value={status}
                onValueChange={(value) => setStatus(value as Status | 'all')}
                options={statusOptions}
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="wallet-customer-source" className="text-sm font-semibold">
                منبع اعتبار
              </label>
              <Select
                id="wallet-customer-source"
                name="source"
                defaultValue="all"
                options={sources}
              />
            </div>
            <DualCalendarPicker name="from" kind="date" label="فعالیت از تاریخ" />
            <DualCalendarPicker name="to" kind="date" label="فعالیت تا تاریخ" />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button type="submit" loading={busy}>
              اعمال فیلترها
            </Button>
            <Button variant="outline" onClick={reset} disabled={busy}>
              پاک کردن فیلترها
            </Button>
            <p className="text-xs text-[var(--admin-color-muted)]">
              بازهٔ فعالیت به وقت تهران است. مانده‌ها در لحظهٔ دریافت گزارش محاسبه می‌شوند.
            </p>
          </div>
        </form>
        <div
          className="mt-4 flex flex-wrap items-center gap-2 border-t border-[var(--admin-color-border)] pt-4"
          aria-label="فیلترهای سریع"
        >
          <span className="text-xs font-semibold">فیلتر سریع</span>
          {([['all', 'همه'], ...statuses] as const).map(([key, label]) => (
            <Button
              key={key}
              size="sm"
              variant={(applied.status ?? 'all') === key ? 'secondary' : 'outline'}
              aria-pressed={(applied.status ?? 'all') === key}
              disabled={busy}
              onClick={() => {
                setStatus(key);
                apply(key);
              }}
            >
              {label}
            </Button>
          ))}
        </div>
        {error && (
          <div className="mt-4">
            <Alert tone="danger">{error}</Alert>
          </div>
        )}
      </Card>
      <Card
        className="min-w-0 xl:col-start-1"
        aria-busy={busy}
        title="فهرست کیف پول مشتریان"
        action={
          listing?.items.length ? (
            <Button variant="outline" size="sm" onClick={() => exportPage(listing.items)}>
              خروجی CSV صفحه
            </Button>
          ) : undefined
        }
      >
        {!listing ? (
          <Alert tone="warning">فهرست کیف پول در دسترس نیست.</Alert>
        ) : (
          <>
            <p className="mb-3 text-xs text-[var(--admin-color-muted)]" aria-live="polite">
              نمایش {formatAdminInteger(listing.items.length)} مورد از{' '}
              {formatAdminInteger(listing.total)} مشتری
              {' · مبالغ به تومان'}
              {applied.source &&
                ' · ماندهٔ ' + (applied.source === 'PURCHASE' ? 'پاداش خرید' : 'پاداش معرفی')}
            </p>
            {listing.items.length > 0 ? (
              <TableScrollRegion label="فهرست کیف پول مشتریان">
                <table className="w-full min-w-[40rem] text-sm">
                  <caption className="sr-only">فهرست کیف پول و ماندهٔ مشتریان به تومان</caption>
                  <thead className="bg-[var(--admin-color-surface-subtle)] text-xs text-[var(--admin-color-muted)]">
                    <tr>
                      {[
                        'مشتری',
                        'موبایل',
                        'قابل مصرف',
                        'در انتظار',
                        'رزروشده',
                        'نزدیک انقضا',
                        'وضعیت',
                        'جزئیات',
                      ].map((label) => (
                        <th
                          scope="col"
                          key={label}
                          className="px-2 py-2.5 text-start whitespace-nowrap"
                        >
                          {label}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--admin-color-border)]">
                    {listing.items.map((row) => (
                      <tr
                        key={row.id}
                        className={
                          selectedId === row.id ? 'bg-[var(--admin-color-primary-soft)]' : undefined
                        }
                      >
                        <th scope="row" className="p-2.5 text-start text-xs">
                          <bdi>{walletCustomerName(row)}</bdi>
                        </th>
                        <td className="p-2.5">
                          <bdi dir="ltr">{formatAdminPhone(row.phone)}</bdi>
                        </td>
                        {[
                          row.availableToman,
                          row.pendingToman,
                          row.reservedToman,
                          row.expiringToman,
                        ].map((amount, index) => (
                          <td key={index} className="p-2.5 text-xs whitespace-nowrap tabular-nums">
                            <bdi>{formatAdminInteger(amount)}</bdi>
                          </td>
                        ))}
                        <td className="p-2.5 whitespace-nowrap">
                          <WalletStatus row={row} />
                        </td>
                        <td className="p-2.5">
                          <ButtonLink
                            size="sm"
                            variant="outline"
                            aria-current={selectedId === row.id ? 'true' : undefined}
                            aria-label={'مشاهدهٔ کیف پول ' + walletCustomerName(row)}
                            href={walletOperationsPath + '?userId=' + row.id + '#wallet-detail'}
                          >
                            مشاهده
                          </ButtonLink>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </TableScrollRegion>
            ) : (
              <p className="rounded-lg bg-[var(--admin-color-surface-subtle)] p-4 text-sm">
                مشتری مطابق فیلترها یافت نشد.
              </p>
            )}
            {(listing.page > 1 || listing.total > listing.page * walletDirectoryPageSize) && (
              <nav
                aria-label="صفحه‌بندی فهرست کیف پول"
                className="mt-4 flex flex-wrap items-center gap-2"
              >
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy || listing.page <= 1}
                  onClick={() => void load({ ...applied, page: listing.page - 1 })}
                >
                  صفحهٔ قبل
                </Button>
                <span className="text-sm">صفحهٔ {formatAdminInteger(listing.page)}</span>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={
                    busy ||
                    listing.page >= 10_000 ||
                    listing.total <= listing.page * walletDirectoryPageSize
                  }
                  onClick={() => void load({ ...applied, page: listing.page + 1 })}
                >
                  صفحهٔ بعد
                </Button>
              </nav>
            )}
          </>
        )}
      </Card>
    </>
  );
}
