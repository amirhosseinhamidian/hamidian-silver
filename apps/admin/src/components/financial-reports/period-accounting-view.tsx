'use client';

import type { components } from '@hamidian/contracts';
import Link from 'next/link';
import { useState } from 'react';
import { FinanceRangeFields } from '@/components/finance/finance-report-controls';
import { useFinanceResource } from '@/components/finance/use-finance-resource';
import { Button } from '@/components/ui/button';
import { DataTable } from '@/components/ui/data-table';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { DualCalendarPicker } from '@/components/ui/dual-calendar-picker';
import { type AdminPermission } from '@/lib/auth/access-control';
import { toman } from '@/lib/finance/report-money';
import { periodRange, persianDay, validRange, type DateRange } from '@/lib/finance/report-period';
import { orderChannelLabels } from '@/lib/orders/orders-model';
import { formatAdminDateTime, formatAdminInteger } from '@/lib/presentation/formatters';
import {
  adjustmentLabels,
  PeriodAccountingForm,
  type PeriodAction,
} from './period-accounting-form';

type Schemas = components['schemas'];
type Report = Schemas['AccountingPeriodReportDto'];
type Period = Schemas['AccountingPeriodStateDto'];
type History = Schemas['AccountingPeriodHistoryDto'];
type Amount = Schemas['AccountingAmountDto'];
const endpoint = '/api/finance/period-accounting';
const labels: Record<string, string> = {
  ...orderChannelLabels,
  UNALLOCATED: 'تخصیص‌نیافته',
  OPENING: 'مرز افتتاحیه',
  SALE_RECOGNITION: 'تحویل فاقد ثبت فروش',
  RETURN_ADJUSTMENT: 'مرجوعی در انتظار تعدیل فروش',
  SUPPLIER_COST: 'تأمین‌کننده با بهای نامشخص',
  ITEM_SOURCE: 'قلم با منبع نامعلوم',
  DEDICATED_COST: 'قلم اختصاصی با بهای نامشخص',
  PAYMENT_REVIEW: 'پرداخت در انتظار بررسی',
  PURCHASE_REVIEW: 'واریزی خرید در انتظار تطبیق',
  EXPENSE_DOCUMENT: 'هزینهٔ فاقد پیوست',
  COST_REVIEW: 'تأیید پوشش بها و هزینه',
  TAX_REVIEW: 'تأیید وضعیت مالیات',
  PLATING_SUPPLY: 'آبکاری تأمین',
  PLATING_OPERATING: 'آبکاری عملیاتی',
  GATEWAY_FEES: 'کارمزد درگاه',
  DEPRECIATION: 'استهلاک',
  TAX: 'مالیات',
};
const basisLabels: Record<string, string> = {
  DIRECT: 'مستقیم',
  DRIVER: 'محرک مستند',
  NET_SALES: 'نسبت فروش خالص با تأیید',
  ITEM_COST: 'نسبت بهای اقلام',
  ITEM_WEIGHT: 'نسبت وزن اقلام',
  PLATED_QUANTITY: 'تعداد اقلام آبکاری',
  UNALLOCATED: 'تخصیص‌نیافته',
};
const titles: Record<PeriodAction, string> = {
  review: 'بررسی پوشش داده‌ها',
  close: 'بستن دوره',
  reopen: 'بازگشایی دوره',
  allocate: 'مبنای تخصیص',
  entries: 'ثبت تعدیل و مستند',
};

export function PeriodAccountingView({ permissions }: { permissions: readonly AdminPermission[] }) {
  const approve = permissions.includes('finance.approve');
  const correct = permissions.includes('finance.correct');
  const [month, setMonth] = useState(() => periodRange('monthly').from);
  const [reportRange, setReportRange] = useState<DateRange>();
  const [revision, refresh] = useState(0);
  const [action, setAction] = useState<PeriodAction>();
  const url = `${endpoint}?month=${encodeURIComponent(month)}`;
  const period = useFinanceResource<Period>(month ? url : null, revision);
  const history = useFinanceResource<History>(
    month && !reportRange && permissions.includes('finance.documents.read')
      ? `${endpoint}/history?month=${encodeURIComponent(month)}`
      : null,
    revision,
  );
  const custom = useFinanceResource<Report>(
    reportRange && validRange(reportRange)
      ? `${endpoint}/report?${new URLSearchParams(reportRange)}`
      : null,
    revision,
  );
  const state = period.value;
  const report = reportRange ? custom.value : state?.report;
  const resource = reportRange ? custom : period;

  return (
    <main className="admin-container space-y-5 py-6 sm:py-8 lg:py-10">
      <header className="space-y-2">
        <h1 className="text-2xl font-black sm:text-3xl">محاسبات و بستن دوره</h1>
        <Link className="text-sm font-semibold underline" href="/finance">
          بازگشت به گزارش‌های مالی
        </Link>
      </header>
      <div className="grid gap-3 rounded-xl border border-[var(--admin-color-border)] p-4 md:grid-cols-2">
        <DualCalendarPicker
          kind="date"
          name="month"
          label="انتخاب روزی از ماه حسابداری"
          value={month}
          onChange={(value) => {
            setMonth(value);
            setReportRange(undefined);
          }}
        />
        <div className="self-end">
          <Button
            variant="outline"
            onClick={() =>
              setReportRange(
                reportRange
                  ? undefined
                  : {
                      from: state?.report.from ?? month,
                      to: state?.report.to ?? month,
                    },
              )
            }
          >
            {reportRange ? 'نمای ماه حسابداری' : 'گزارش بازهٔ دلخواه'}
          </Button>
        </div>
        {reportRange && (
          <FinanceRangeFields label="بازهٔ گزارش" value={reportRange} onChange={setReportRange} />
        )}
        {reportRange && !validRange(reportRange) && (
          <p role="alert">بازهٔ معتبر حداکثر ۳۶۷ روزه انتخاب کنید.</p>
        )}
      </div>
      {resource.loading && <p role="status">در حال محاسبهٔ گزارش…</p>}
      {resource.error && <p role="alert">{resource.error}</p>}
      {!month && !reportRange && <p>ماهی را برای مشاهدهٔ گزارش انتخاب کنید.</p>}
      {!reportRange && state && (
        <section className="space-y-3" aria-label="وضعیت دوره">
          <p>
            {persianDay(state.month)} تا {persianDay(state.endDay)} ·{' '}
            {state.closedAt ? `بسته‌شده در ${formatAdminDateTime(state.closedAt)}` : 'باز'}
          </p>
          {approve && (
            <div className="flex flex-wrap gap-2">
              {state.closedAt ? (
                <>
                  {correct && (
                    <Button variant="outline" onClick={() => setAction('reopen')}>
                      بازگشایی دوره
                    </Button>
                  )}
                  {correct && permissions.includes('finance.record') && (
                    <Button variant="outline" onClick={() => setAction('entries')}>
                      تعدیل این دوره در ماه باز
                    </Button>
                  )}
                </>
              ) : (
                <>
                  <Button variant="outline" onClick={() => setAction('review')}>
                    بررسی پوشش داده‌ها
                  </Button>
                  <Button variant="outline" onClick={() => setAction('allocate')}>
                    مبنای تخصیص
                  </Button>
                  {permissions.includes('finance.record') && (
                    <Button variant="outline" onClick={() => setAction('entries')}>
                      ثبت تعدیل و مستند
                    </Button>
                  )}
                  {state.endDay < periodRange('daily').to && (
                    <Button onClick={() => setAction('close')}>بستن دوره</Button>
                  )}
                </>
              )}
            </div>
          )}
        </section>
      )}
      {report && <PeriodReport report={report} />}
      {history.error && <p role="alert">{history.error}</p>}
      {history.value && !reportRange && <PeriodHistory history={history.value} />}
      <Dialog
        open={!!action}
        onOpenChange={(open) => {
          if (!open) setAction(undefined);
        }}
      >
        {action && state && (
          <DialogContent title={titles[action]}>
            <PeriodAccountingForm
              key={`${state.month}:${state.version}:${action}`}
              action={action}
              period={state}
              endpoint={endpoint}
              canCorrect={correct}
              onSaved={() => {
                setAction(undefined);
                refresh((value) => value + 1);
              }}
            />
          </DialogContent>
        )}
      </Dialog>
    </main>
  );
}

function PeriodReport({ report }: { report: Report }) {
  const metric = [
    ['فروش خالص کالا', toman(report.salesToman)],
    ['درآمد حمل', toman(report.shippingToman)],
    ['دریافت مشتری', toman(report.customerReceiptsToman)],
    ['بازپرداخت مشتری', toman(report.customerRefundsToman)],
    ['ورود وجه', toman(report.cashInToman)],
    ['خروج وجه', toman(report.cashOutToman)],
    ['سفارش باز', formatAdminInteger(report.openOrderCount)],
    ['بهای معلوم', toman(report.total.knownCostToman)],
    ['بهای تخمینی', toman(report.total.estimatedCostToman)],
    ['هزینهٔ عملیاتی', toman(report.total.operatingExpenseToman)],
    ['مالیات ثبت‌شده', toman(report.total.confirmedIncomeTaxToman)],
    ['برآورد مستقل مالیات', toman(report.estimatedIncomeTaxToman)],
    ['سود ناخالص', amountText(report.total.grossProfit)],
    ['سود پیش از مالیات', amountText(report.total.beforeTax)],
    ['سود پس از مالیات', amountText(report.total.afterTax)],
  ];
  return (
    <>
      <dl aria-label="خلاصهٔ دوره" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {metric.map(([title, value]) => (
          <div
            key={title}
            className="rounded-xl border border-[var(--admin-color-border)] bg-[var(--admin-color-surface)] p-4"
          >
            <dt className="text-sm text-[var(--admin-color-muted)]">{title}</dt>
            <dd className="mt-1 font-bold">{value}</dd>
          </div>
        ))}
      </dl>
      <section className="space-y-2" aria-labelledby="period-checks">
        <h2 id="period-checks" className="text-lg font-bold">
          چک‌لیست دوره
        </h2>
        <ul className="grid gap-2 text-sm sm:grid-cols-2">
          {report.checks.map(({ code, count }) => (
            <li
              key={code}
              className="flex justify-between gap-3 rounded-lg border border-[var(--admin-color-border)] p-2.5"
            >
              <span>{labels[code] ?? code}</span>
              <strong>{count ? `${formatAdminInteger(count)} مورد باز` : 'بررسی شد'}</strong>
            </li>
          ))}
        </ul>
      </section>
      <DataTable
        caption="سود و هزینهٔ کانال‌ها به تومان"
        rows={report.channels}
        getRowKey={(row) => row.channel}
        columns={[
          { id: 'channel', header: 'کانال', cell: (row) => labels[row.channel] },
          { id: 'sales', header: 'درآمد خالص', cell: (row) => toman(row.netRevenueToman) },
          { id: 'cost', header: 'بهای معلوم', cell: (row) => toman(row.knownCostToman) },
          { id: 'estimate', header: 'بهای تخمینی', cell: (row) => toman(row.estimatedCostToman) },
          { id: 'ops', header: 'هزینهٔ عملیاتی', cell: (row) => toman(row.operatingExpenseToman) },
          { id: 'tax', header: 'مالیات واقعی', cell: (row) => toman(row.confirmedIncomeTaxToman) },
          { id: 'pre', header: 'قبل از مالیات', cell: (row) => amountText(row.beforeTax) },
          { id: 'after', header: 'بعد از مالیات', cell: (row) => amountText(row.afterTax) },
        ]}
      />
      <details>
        <summary className="cursor-pointer py-2 font-semibold">جزئیات مبنای تخصیص هزینه</summary>
        <DataTable
          caption="تخصیص هزینه و مبلغ تخصیص‌نیافته"
          rows={report.allocations}
          getRowKey={(row) => `${row.source}:${row.channel}:${row.component}:${row.basis}`}
          columns={[
            {
              id: 'source',
              header: 'منبع',
              cell: (row) => report.sourceLabels[row.source] ?? labels[row.source] ?? row.source,
            },
            { id: 'basis', header: 'مبنای تخصیص', cell: (row) => basisLabels[row.basis] },
            { id: 'channel', header: 'کانال', cell: (row) => labels[row.channel] },
            { id: 'amount', header: 'مبلغ', cell: (row) => toman(row.amountToman) },
          ]}
        />
      </details>
    </>
  );
}

function PeriodHistory({ history }: { history: History }) {
  const actions: Record<string, string> = {
    REVIEW: 'بررسی',
    ALLOCATE: 'تخصیص',
    CLOSE: 'بستن دوره',
    REOPEN: 'بازگشایی',
  };
  return (
    <details>
      <summary className="cursor-pointer py-2 font-semibold">سوابق و مستندات دوره</summary>
      <div className="space-y-3">
        <DataTable
          caption={`مستندات اخیر از ${formatAdminInteger(history.totalEntries)} ثبت`}
          rows={history.entries}
          getRowKey={(row) => row.id}
          columns={[
            { id: 'day', header: 'تاریخ مؤثر', cell: (row) => persianDay(row.effectiveDay) },
            { id: 'kind', header: 'نوع ثبت', cell: (row) => adjustmentLabels[row.kind] },
            { id: 'amount', header: 'مبلغ', cell: (row) => toman(row.amountToman) },
            { id: 'evidence', header: 'مرجع سند', cell: (row) => row.evidence },
            {
              id: 'original',
              header: 'دورهٔ اصلی',
              cell: (row) => (row.originalPeriodDay ? persianDay(row.originalPeriodDay) : '—'),
            },
            { id: 'reason', header: 'دلیل', cell: (row) => row.reason },
          ]}
        />
        <DataTable
          caption="تاریخچهٔ تغییر وضعیت دوره"
          rows={history.revisions}
          getRowKey={(row) => row.createdAt + row.action}
          columns={[
            { id: 'day', header: 'زمان ثبت', cell: (row) => formatAdminDateTime(row.createdAt) },
            { id: 'action', header: 'عملیات', cell: (row) => actions[row.action] },
            { id: 'reason', header: 'دلیل', cell: (row) => row.reason },
          ]}
        />
      </div>
    </details>
  );
}

function amountText(value: Amount) {
  if (value.amountToman === null) return 'نامشخص · دادهٔ ناکافی';
  return `${toman(value.amountToman)}${value.quality === 'ESTIMATED' ? ' · تخمینی' : ''}`;
}
