'use client';

import { Button } from '@/components/ui/button';
import { DataTable, type DataTableColumn } from '@/components/ui/data-table';
import { FinanceBars } from '@/components/finance/finance-report-controls';
import { formatAdminInteger } from '@/lib/presentation/formatters';
import { summarize, type ReportTotal } from '@/lib/supplier-transfers/report';

import { rangeLabel, type DateRange } from '@/lib/finance/report-period';
import { millions, toman } from '@/lib/finance/report-money';
export { rangeLabel } from '@/lib/finance/report-period';
export { toman } from '@/lib/finance/report-money';

export { FinanceRangeFields as TransferRangeFields } from '@/components/finance/finance-report-controls';

type Report = ReturnType<typeof summarize>;
type Period = Report['periods'][number];

export function SupplierTransferSummary({ report }: { report: Report }) {
  const { totals, periods, suppliers } = report;
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <Metric label="مجموع واریزی‌ها" value={millions(totals.paid)} title={toman(totals.paid)} />
        <Metric label="تعداد واریزی‌ها" value={formatAdminInteger(totals.count)} />
        <Metric
          label="تأمین‌کنندگان دارای واریزی"
          value={formatAdminInteger(totals.suppliers.size)}
        />
      </div>
      <div className="flex flex-wrap gap-x-6 gap-y-2 rounded-xl border border-[var(--admin-color-border)] bg-[var(--admin-color-surface)] p-4 text-sm">
        <span>
          برگشت وجه <strong>{toman(totals.returned)}</strong>
        </span>
        <span>
          خالص خروج وجه <strong>{toman(totals.paid - totals.returned)}</strong>
        </span>
      </div>
      <div className="grid gap-4 xl:grid-cols-2">
        <FinanceBars
          format={toman}
          title="روند واریزی‌ها"
          entries={periods.map((period) => ({
            key: period.range.from,
            label: rangeLabel(period.range),
            amount: period.total.paid,
          }))}
        />
        <FinanceBars
          format={toman}
          title="واریزی به تفکیک تأمین‌کننده"
          entries={suppliers.map((supplier, index) => ({
            key: String(index),
            label: supplier.name,
            amount: supplier.total.paid,
          }))}
        />
      </div>
    </div>
  );
}

export function SupplierTransferPeriods({
  report,
  onSelect,
}: {
  report: Report;
  onSelect: (range: DateRange) => void;
}) {
  const columns: DataTableColumn<Period>[] = [
    { id: 'range', header: 'بازه', cell: ({ range }) => rangeLabel(range) },
    { id: 'count', header: 'واریزی‌ها', cell: ({ total }) => formatAdminInteger(total.count) },
    {
      id: 'suppliers',
      header: 'تأمین‌کنندگان',
      cell: ({ total }) => formatAdminInteger(total.suppliers.size),
    },
    { id: 'paid', header: 'واریزی', cell: ({ total }) => toman(total.paid) },
    { id: 'returned', header: 'برگشت', cell: ({ total }) => toman(total.returned) },
    { id: 'net', header: 'خالص', cell: ({ total }) => toman(total.paid - total.returned) },
    {
      id: 'details',
      header: 'جزئیات',
      cell: ({ range }) => (
        <Button
          variant="outline"
          size="sm"
          onClick={() => onSelect(range)}
          aria-label={`جزئیات بازه ${rangeLabel(range)}`}
        >
          جزئیات
        </Button>
      ),
    },
  ];
  return (
    <>
      <DataTable
        caption="گزارش دوره‌های واریزی"
        getRowKey={(row) => row.range.from}
        rows={report.periods}
        columns={columns}
        emptyTitle="گردشی در این بازه ثبت نشده است"
      />
      <PeriodTotal total={report.totals} />
    </>
  );
}

function PeriodTotal({ total }: { total: ReportTotal }) {
  return (
    <p className="rounded-lg bg-[var(--admin-color-surface-muted)] p-3 text-sm leading-7">
      <strong>جمع کل</strong> · {formatAdminInteger(total.count)} واریزی ·{' '}
      {formatAdminInteger(total.suppliers.size)} تأمین‌کنندهٔ یکتا · {toman(total.paid)} واریزی ·{' '}
      {toman(total.returned)} برگشت · {toman(total.paid - total.returned)} خالص
    </p>
  );
}

function Metric({ label, value, title }: { label: string; value: string; title?: string }) {
  return (
    <div className="rounded-xl border border-[var(--admin-color-border)] bg-[var(--admin-color-surface)] p-4">
      <p className="text-sm text-[var(--admin-color-muted)]">{label}</p>
      <p title={title} className="mt-2 break-words text-xl font-black">
        {value}
      </p>
    </div>
  );
}
