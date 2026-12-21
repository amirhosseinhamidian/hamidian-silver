'use client';

import { DualCalendarPicker } from '@/components/ui/dual-calendar-picker';
import type { DateRange } from '@/lib/finance/report-period';

export function FinanceRangeFields({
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

export function FinanceBars({
  title,
  entries,
  format,
}: {
  title: string;
  entries: { key: string; label: string; amount: bigint | null }[];
  format: (amount: bigint) => string;
}) {
  const maximum = entries.reduce(
    (highest, { amount }) => (amount !== null && amount > highest ? amount : highest),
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
                <strong>{amount === null ? 'ثبت نشده' : format(amount)}</strong>
              </div>
              <div className="h-2 rounded bg-[var(--admin-color-surface-muted)]" aria-hidden="true">
                <div
                  className="h-2 rounded bg-[var(--admin-color-primary)]"
                  style={{
                    width: `${maximum && amount !== null ? Number((amount * BigInt(1000)) / maximum) / 10 : 0}%`,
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
