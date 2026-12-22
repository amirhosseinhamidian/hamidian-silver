'use client';

import type { components } from '@hamidian/contracts';
import Link from 'next/link';
import { useEffect, useState, type FormEvent } from 'react';
import { RateSource } from '@/components/market-rates/market-rates';
import { Button } from '@/components/ui/button';
import { DataTable } from '@/components/ui/data-table';
import { Dialog, DialogContent, DialogTrigger } from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/form-control';
import { FormField } from '@/components/ui/form-field';
import { Select } from '@/components/ui/select';
import { FinanceRequestError, requestFinanceResource } from '@/lib/finance/resource-client';
import { formatCalendarDay } from '@/lib/presentation/dual-calendar';
import {
  formatAdminDateTime,
  formatAdminInteger,
  toPersianDigits,
} from '@/lib/presentation/formatters';
import {
  FinanceFundForm,
  fundAllocationLabels,
  fundAssetLabels,
  fundsEndpoint,
} from './finance-fund-form';

import { FundMovementActions, type FundMovementAccess } from './fund-movement-actions';
import { FundAllocationPanel } from './fund-allocation-panel';
import { FundAnalysis } from './fund-analysis';

type Fund = components['schemas']['FinanceFundDto'];
type FundsPage = components['schemas']['FinanceFundsPageDto'];
const panel =
  'rounded-xl border border-[var(--admin-color-border)] bg-[var(--admin-color-surface)] p-4';
const number = new Intl.NumberFormat('fa-IR');

function assetUnit(asset: components['schemas']['FundAsset']) {
  if (asset.startsWith('COIN_')) return 'عدد ' + fundAssetLabels[asset];
  if (asset.startsWith('GOLD_') || asset.startsWith('SILVER_'))
    return 'گرم ' + fundAssetLabels[asset];
  return fundAssetLabels[asset];
}

export function FinanceFundsView({
  canApprove,
  canApproveAllocation,
  canSelectAccount,
  movementAccess,
  initialStatus,
  initialPage,
}: {
  canApprove: boolean;
  canApproveAllocation: boolean;
  canSelectAccount: boolean;
  movementAccess: FundMovementAccess;
  initialStatus: string;
  initialPage: number;
}) {
  const [status, setStatus] = useState(initialStatus);
  const [page, setPage] = useState(initialPage);
  const [version, setVersion] = useState(0);
  const [data, setData] = useState<{ key: string; result: FundsPage | null }>();
  const [createOpen, setCreateOpen] = useState(false);
  const [notice, setNotice] = useState('');
  const key = new URLSearchParams({ status, page: String(page) }).toString();

  useEffect(() => {
    const controller = new AbortController();
    void requestFinanceResource<FundsPage>(fundsEndpoint + '?' + key, {
      signal: controller.signal,
    })
      .then((result) => {
        if (!controller.signal.aborted) setData({ key, result });
      })
      .catch(() => {
        if (!controller.signal.aborted) setData({ key, result: null });
      });
    return () => controller.abort();
  }, [key, version]);

  function reload(message: string) {
    setNotice(message);
    setPage(1);
    setVersion((count) => count + 1);
  }

  const result = data?.key === key ? data.result : undefined;

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <h1 className="text-2xl font-black sm:text-3xl">صندوق‌ها و اهداف مالی</h1>
        {canApprove && (
          <Dialog open={createOpen} onOpenChange={setCreateOpen}>
            <DialogTrigger asChild>
              <Button>ایجاد صندوق</Button>
            </DialogTrigger>
            <DialogContent title="ایجاد صندوق" description="هدف عددی و محل نگهداری اختیاری‌اند.">
              <FinanceFundForm
                canSelectAccount={canSelectAccount}
                onCreated={() => {
                  setCreateOpen(false);
                  setStatus('active');
                  reload('صندوق ایجاد شد.');
                }}
              />
            </DialogContent>
          </Dialog>
        )}
      </header>
      {notice && (
        <p role="status" className="text-sm">
          {notice}
        </p>
      )}
      <FundAnalysis version={version} access={movementAccess}>
        <div className="max-w-xs">
          <FormField id="fund-list-status" label="وضعیت صندوق">
            {(control) => (
              <Select
                {...control}
                value={status}
                onValueChange={(value) => {
                  setStatus(value);
                  setPage(1);
                  setNotice('');
                }}
                options={[
                  { value: 'active', label: 'صندوق‌های فعال' },
                  { value: 'archived', label: 'صندوق‌های بایگانی‌شده' },
                ]}
              />
            )}
          </FormField>
        </div>
        {result === undefined && (
          <p role="status" className={panel}>
            در حال خواندن صندوق‌ها…
          </p>
        )}
        {result === null && (
          <p role="alert" className={panel}>
            دریافت صندوق‌ها ممکن نشد.{' '}
            <Button variant="outline" size="sm" onClick={() => reload('')}>
              تلاش دوباره
            </Button>
          </p>
        )}
        {result?.rows.length === 0 && <p className={panel}>صندوقی در این وضعیت ثبت نشده است.</p>}
        {result && result.rows.length > 0 && (
          <>
            <ul className="grid gap-3 lg:grid-cols-2" aria-label="صندوق‌ها">
              {result.rows.map((fund) => (
                <li key={fund.id} className={panel + ' min-w-0 space-y-3'}>
                  <h2 className="break-words text-lg font-bold">{fund.name}</h2>
                  {fund.description && (
                    <p className="break-words text-sm text-[var(--admin-color-muted)]">
                      {fund.description}
                    </p>
                  )}
                  <dl className="grid gap-2 text-sm sm:grid-cols-2">
                    <Metric title="ارزش روز" value={amount(fund.valueToman, 'تومان')} />
                    <Metric title="معادل دلاری" value={amount(fund.valueUsd, 'دلار')} />
                    <Metric title="بهای معامله" value={amount(fund.costBasisToman, 'تومان')} />
                    <Metric
                      title="هدف"
                      value={
                        fund.goal
                          ? amount(fund.goal.quantity, assetUnit(fund.goal.asset))
                          : 'بدون هدف عددی'
                      }
                    />
                    {fund.goal?.date && (
                      <Metric
                        title="تاریخ هدف"
                        value={toPersianDigits(
                          formatCalendarDay(Date.parse(fund.goal.date), 'persian'),
                        )}
                      />
                    )}
                    {fund.goal && (
                      <Metric title="پیشرفت" value={amount(fund.progressPercent, '٪')} />
                    )}
                    <Metric
                      title="روش تخصیص"
                      value={fund.archivedAt ? 'متوقف' : fundAllocationLabels[fund.allocationMode]}
                    />
                    {!fund.archivedAt && fund.allocationValue && (
                      <Metric
                        title="قاعدهٔ ماهانه"
                        value={amount(
                          fund.allocationValue,
                          fund.allocationMode === 'PERCENT' ? '٪' : 'تومان',
                        )}
                      />
                    )}
                    {fund.accountLabel && <Metric title="حساب نگهداری" value={fund.accountLabel} />}
                    {fund.location && <Metric title="محل نگهداری" value={fund.location} />}
                  </dl>
                  {fund.archivedAt && (
                    <p className="break-words text-sm">دلیل بایگانی: {fund.archiveReason}</p>
                  )}
                  {fund.positions.length > 0 && (
                    <details>
                      <summary className="cursor-pointer text-sm font-semibold">
                        دارایی‌ها و مبنای نرخ
                      </summary>
                      <div className="mt-2">
                        <DataTable
                          caption="مقدار واقعی، بهای معامله و نرخ ارزش‌گذاری"
                          rows={fund.positions}
                          getRowKey={(row) => row.asset}
                          columns={[
                            {
                              id: 'quantity',
                              header: 'مقدار',
                              cell: (row) => amount(row.quantity, assetUnit(row.asset)),
                            },
                            {
                              id: 'cost',
                              header: 'بهای معامله',
                              cell: (row) => amount(row.costBasisToman, 'تومان'),
                            },
                            {
                              id: 'value',
                              header: 'ارزش روز',
                              cell: (row) => amount(row.marketValueToman, 'تومان'),
                            },
                            {
                              id: 'rate',
                              header: 'منبع نرخ',
                              cell: (row) =>
                                row.rate ? (
                                  <>
                                    <RateSource source={row.rate.source} /> ·{' '}
                                    {formatAdminDateTime(row.rate.observedAt)}
                                    {row.rateStatus === 'STALE' && ' · قدیمی'}
                                  </>
                                ) : (
                                  '—'
                                ),
                            },
                          ]}
                        />
                      </div>
                    </details>
                  )}
                  <Link
                    className="inline-block text-sm font-semibold text-[var(--admin-color-primary)] underline"
                    href={'/finance/funds/' + fund.id + '?' + key}
                  >
                    مشاهدهٔ جزئیات {fund.name}
                  </Link>
                  <FundMovementActions
                    fund={fund}
                    access={movementAccess}
                    onChanged={(message) => {
                      setNotice(message);
                      setVersion((count) => count + 1);
                    }}
                  />
                  {canApprove && !fund.archivedAt && (
                    <ArchiveFund fund={fund} onArchived={() => reload('صندوق بایگانی شد.')} />
                  )}
                </li>
              ))}
            </ul>
            {result.total > result.limit && (
              <nav aria-label="صفحه‌بندی صندوق‌ها" className="flex items-center gap-3">
                <Button variant="outline" disabled={page <= 1} onClick={() => setPage(page - 1)}>
                  صفحهٔ قبل
                </Button>
                <span>صفحهٔ {formatAdminInteger(page)}</span>
                <Button
                  variant="outline"
                  disabled={page * result.limit >= result.total}
                  onClick={() => setPage(page + 1)}
                >
                  صفحهٔ بعد
                </Button>
              </nav>
            )}
          </>
        )}
        <FundAllocationPanel
          canApprove={canApproveAllocation}
          onApproved={() => reload('تخصیص سود ثبت شد.')}
        />
      </FundAnalysis>
    </div>
  );
}

function Metric({ title, value }: { title: string; value: string }) {
  return (
    <div className="min-w-0 space-y-0.5 break-words">
      <dt className="text-xs text-[var(--admin-color-muted)]">{title}</dt>
      <dd className="font-semibold">{value}</dd>
    </div>
  );
}

function amount(value: string | null, unit: string) {
  if (value === null) return 'نامشخص';
  const [integer, fraction] = value.split('.');
  const grouped = number.format(BigInt(integer));
  return grouped + (fraction ? '٫' + toPersianDigits(fraction) : '') + ' ' + unit;
}

function ArchiveFund({ fund, onArchived }: { fund: Fund; onArchived: () => void }) {
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const hasHoldings = fund.positions.some(({ quantity }) => /[1-9]/.test(quantity));

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const reason = String(new FormData(event.currentTarget).get('reason') ?? '').trim();
    if (!reason) return setError('دلیل بایگانی را وارد کنید.');
    setSaving(true);
    setError('');
    try {
      await requestFinanceResource(fundsEndpoint + '/' + fund.id + '/archive', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason }),
      });
      setOpen(false);
      onArchived();
    } catch (failure) {
      setError(
        failure instanceof FinanceRequestError && failure.status === 409
          ? 'مانده یا وضعیت صندوق تغییر کرده است. وضعیت صندوق را دوباره بررسی کنید.'
          : failure instanceof Error
            ? failure.message
            : 'بایگانی انجام نشد.',
      );
    } finally {
      setSaving(false);
    }
  }

  return hasHoldings ? (
    <p className="text-xs text-[var(--admin-color-muted)]">
      برای بایگانی، ابتدا ماندهٔ دارایی صندوق را تعیین تکلیف کنید.
    </p>
  ) : (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm" variant="outline">
          بایگانی {fund.name}
        </Button>
      </DialogTrigger>
      <DialogContent
        size="sm"
        title="بایگانی صندوق"
        description="تخصیص این صندوق متوقف می‌شود و سابقه برای بررسی باقی می‌ماند."
      >
        <form onSubmit={submit} className="space-y-3">
          <FormField id={`fund-archive-${fund.id}`} label="دلیل بایگانی" required>
            {(control) => (
              <Textarea {...control} name="reason" required maxLength={500} disabled={saving} />
            )}
          </FormField>
          {error && (
            <p role="alert" className="text-sm text-[var(--admin-color-danger)]">
              {error}
            </p>
          )}
          <Button type="submit" disabled={saving}>
            {saving ? 'در حال ثبت…' : 'تأیید بایگانی'}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
