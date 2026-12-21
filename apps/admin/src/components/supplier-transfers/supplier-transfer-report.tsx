'use client';

import { Button } from '@/components/ui/button';
import { DataTable, type DataTableColumn } from '@/components/ui/data-table';
import { DualCalendarPicker } from '@/components/ui/dual-calendar-picker';
import { formatAdminInteger } from '@/lib/presentation/formatters';
import {
  persianDay,
  summarize,
  type DateRange,
  type ReportTotal,
} from '@/lib/supplier-transfers/report';

const exact = new Intl.NumberFormat('fa-IR');
const compact = new Intl.NumberFormat('fa-IR', { maximumFractionDigits: 2 });

export const toman = (value: string | bigint) => `${exact.format(BigInt(value))} تومان`;
const millions = (value: bigint) => `${compact.format(Number(value) / 1e6)} میلیون تومان`;
export const rangeLabel = (range: DateRange) =>
  range.from === range.to
    ? persianDay(range.from)
    : `${persianDay(range.from)} تا ${persianDay(range.to)}`;

export function TransferRangeFields({
  label,
  value,
  onChange,
}: {
  label: string;
  value: DateRange;
  onChange: (value: DateRange) => void;
}) {
  return (
    <fieldset className="min-w-0">
      <legend className="mb-2 text-sm font-semibold">{label}</legend>
      <div className="grid gap-2 sm:grid-cols-2">
        <DualCalendarPicker
          label={`${label} از`}
          kind="date"
          value={value.from}
          onChange={(from) => onChange({ ...value, from })}
        />
        <DualCalendarPicker
          label={`${label} تا`}
          kind="date"
          value={value.to}
          onChange={(to) => onChange({ ...value, to })}
        />
      </div>
    </fieldset>
  );
}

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
        <Bars
          title="روند واریزی‌ها"
          entries={periods.map((period) => ({
            key: period.range.from,
            label: rangeLabel(period.range),
            amount: period.total.paid,
          }))}
        />
        <Bars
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

function Bars({
  title,
  entries,
}: {
  title: string;
  entries: { key: string; label: string; amount: bigint }[];
}) {
  const maximum = entries.reduce(
    (highest, { amount }) => (amount > highest ? amount : highest),
    BigInt(0),
  );
  return (
    <section className="min-w-0 rounded-xl border border-[var(--admin-color-border)] bg-[var(--admin-color-surface)] p-4">
      <h2 className="text-sm font-bold">{title}</h2>
      {!entries.length ? (
        <p className="mt-3 text-sm text-[var(--admin-color-muted)]">داده‌ای در این بازه نیست.</p>
      ) : (
        <ol className="mt-3 max-h-72 space-y-3 overflow-auto pe-2">
          {entries.map(({ key, label, amount }) => (
            <li className="min-w-0 space-y-1 text-xs" key={key}>
              <div className="flex flex-wrap justify-between gap-2">
                <span className="break-words">{label}</span>
                <strong>{toman(amount)}</strong>
              </div>
              <div className="h-2 rounded bg-[var(--admin-color-surface-muted)]" aria-hidden="true">
                <div
                  className="h-2 rounded bg-[var(--admin-color-primary)]"
                  style={{
                    width: `${maximum ? Number((amount * BigInt(1000)) / maximum) / 10 : 0}%`,
                  }}
                />
              </div>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
