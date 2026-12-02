'use client';

import { useState, type FormEvent } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { DualCalendarPicker } from '@/components/ui/dual-calendar-picker';
import { Select } from '@/components/ui/select';
import { calendarDayMilliseconds, readCalendarValue } from '@/lib/presentation/dual-calendar';
import {
  loyaltyKindLabels,
  loyaltyMaxDays,
  loyaltyPeriodError,
  loyaltyReportCsv,
  loyaltyReportPath,
  loyaltySourceLabels,
  type LoyaltyFilters,
  type LoyaltyTransaction,
} from '@/lib/reward-policies/loyalty-report';

export function LoyaltyReportFilters({
  filters,
  items,
  canReadOrders,
}: Readonly<{
  filters: LoyaltyFilters;
  items: readonly LoyaltyTransaction[];
  canReadOrders: boolean;
}>) {
  const [error, setError] = useState(false);

  function validate(event: FormEvent<HTMLFormElement>) {
    const fields = new FormData(event.currentTarget);
    const from = readCalendarValue(String(fields.get('from') ?? ''), 'date');
    const to = readCalendarValue(String(fields.get('to') ?? ''), 'date');
    if (
      !from ||
      !to ||
      to.day < from.day ||
      to.day - from.day >= loyaltyMaxDays * calendarDayMilliseconds
    ) {
      event.preventDefault();
      setError(true);
    }
  }

  function downloadCsv() {
    const url = URL.createObjectURL(
      new Blob([loyaltyReportCsv(items, canReadOrders)], { type: 'text/csv;charset=utf-8' }),
    );
    const link = document.createElement('a');
    link.href = url;
    link.download = `loyalty-${filters.from}-${filters.to}-page-${filters.page}.csv`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }

  return (
    <form
      action={loyaltyReportPath}
      onSubmit={validate}
      aria-label="فیلتر گزارش وفاداری"
      className="space-y-3 rounded-[var(--admin-radius-lg)] border border-[var(--admin-color-border)] bg-[var(--admin-color-surface)] p-4"
    >
      <div className="grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-[repeat(4,minmax(0,1fr))_auto]">
        <DualCalendarPicker
          kind="date"
          name="from"
          label="از تاریخ"
          defaultValue={filters.from}
          onChange={() => setError(false)}
          required
        />
        <DualCalendarPicker
          kind="date"
          name="to"
          label="تا تاریخ"
          defaultValue={filters.to}
          onChange={() => setError(false)}
          required
        />
        <div className="min-w-0 space-y-1.5">
          <label
            htmlFor="loyalty-source"
            className="text-xs font-semibold text-[var(--admin-color-muted)]"
          >
            منبع اعتبار
          </label>
          <Select
            id="loyalty-source"
            name="source"
            defaultValue={filters.source ?? ''}
            options={[
              { value: '', label: 'همهٔ منابع' },
              ...Object.entries(loyaltySourceLabels).map(([value, label]) => ({ value, label })),
            ]}
          />
        </div>
        <div className="min-w-0 space-y-1.5">
          <label
            htmlFor="loyalty-kind"
            className="text-xs font-semibold text-[var(--admin-color-muted)]"
          >
            نوع تراکنش
          </label>
          <Select
            id="loyalty-kind"
            name="kind"
            aria-describedby="loyalty-kind-scope"
            defaultValue={filters.kind ?? ''}
            options={[
              { value: '', label: 'همهٔ تراکنش‌ها' },
              ...Object.entries(loyaltyKindLabels).map(([value, label]) => ({ value, label })),
            ]}
          />
        </div>
        <div className="flex flex-wrap gap-2 sm:col-span-2 lg:col-span-1">
          <Button type="submit">اعمال فیلتر</Button>
          <Button variant="outline" onClick={downloadCsv} disabled={!items.length}>
            CSV همین صفحه
          </Button>
        </div>
      </div>
      <p id="loyalty-kind-scope" className="text-xs leading-5 text-[var(--admin-color-muted)]">
        تاریخ‌ها به وقت تهران هستند. نوع تراکنش فقط جدول و خروجی آن را فیلتر می‌کند.
      </p>
      {error && <Alert tone="danger">{loyaltyPeriodError}</Alert>}
    </form>
  );
}
