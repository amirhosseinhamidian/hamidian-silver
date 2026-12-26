'use client';

import { useState, type FormEvent } from 'react';
import { workingDays } from '@/components/suppliers/supplier-sheet';
import { Alert } from '@/components/ui/alert';
import { BottomSheet, BottomSheetContent, BottomSheetTrigger } from '@/components/ui/bottom-sheet';
import { Button } from '@/components/ui/button';
import { DualCalendarPicker } from '@/components/ui/dual-calendar-picker';
import { formatPlanningDay, type PlanningCalendar } from '@/lib/orders/order-planning-model';
import { submitOrderOperation } from '@/lib/orders/order-operation-request';
import { toAsciiDigits } from '@/lib/presentation/formatters';

export const planningFieldClass =
  'min-h-10 w-full min-w-0 rounded-[var(--admin-radius-md)] border border-[var(--admin-color-border)] bg-[var(--admin-color-surface)] px-3 text-sm outline-none focus-visible:shadow-[var(--admin-focus-ring)]';

export function OrderPlanningCalendar({
  calendar,
  onSaved,
}: {
  calendar: PlanningCalendar;
  onSaved: () => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <BottomSheet open={open} onOpenChange={setOpen}>
      <BottomSheetTrigger asChild>
        <Button variant="outline">تنظیم تقویم و زمان تأمین</Button>
      </BottomSheetTrigger>
      {open && (
        <BottomSheetContent
          title="تقویم کاری سفارش‌ها"
          description="روزهای کاری، تعطیلی‌ها و فاصله پیشنهادی تأمین و ارسال را تنظیم کنید."
        >
          <CalendarEditor
            calendar={calendar}
            onSaved={() => {
              setOpen(false);
              onSaved();
            }}
          />
        </BottomSheetContent>
      )}
    </BottomSheet>
  );
}

function CalendarEditor({
  calendar,
  onSaved,
}: {
  calendar: PlanningCalendar;
  onSaved: () => void;
}) {
  const [holidays, setHolidays] = useState(calendar.holidays);
  const [newHoliday, setNewHoliday] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [days, setDays] = useState(calendar.workingDays);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (loading) return;
    setError('');
    const form = new FormData(event.currentTarget);
    const offsets = ['supply', 'dispatch'].map((name) => {
      const value = toAsciiDigits(String(form.get(name) ?? '').trim());
      return value === '' ? null : /^\d{1,3}$/.test(value) ? Number(value) : NaN;
    });
    if (
      !days.length ||
      offsets.some((value) => value !== null && (!Number.isInteger(value) || value > 365))
    ) {
      setError('حداقل یک روز کاری انتخاب کنید و زمان‌ها را بین صفر و ۳۶۵ روز وارد کنید.');
      return;
    }
    if (newHoliday && !holidays.includes(newHoliday)) {
      setError('تاریخ انتخاب‌شده را به تعطیلی‌ها اضافه کنید یا انتخاب را پاک کنید.');
      return;
    }
    setLoading(true);
    try {
      const result = await submitOrderOperation('/api/order-planning/calendar', {
        workingDays: days,
        holidays,
        defaultSupplyDays: offsets[0],
        dispatchDays: offsets[1],
        revision: calendar.revision,
      });
      if (result.error) setError(result.error);
      else onSaved();
    } finally {
      setLoading(false);
    }
  }

  return (
    <form className="space-y-4" onSubmit={submit}>
      <fieldset className="space-y-2">
        <legend className="text-sm font-semibold">روزهای کاری فروشگاه</legend>
        <div className="flex flex-wrap gap-2">
          {workingDays.map(([value, label]) => (
            <label
              key={value}
              className="flex min-h-10 items-center gap-1.5 rounded-lg border border-[var(--admin-color-border)] px-2 text-sm"
            >
              <input
                type="checkbox"
                checked={days.includes(value)}
                onChange={(event) =>
                  setDays(
                    event.target.checked ? [...days, value] : days.filter((day) => day !== value),
                  )
                }
                className="size-4 accent-[var(--admin-color-primary)]"
              />
              {label}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="grid gap-1.5 text-sm font-medium">
          زمان پیش‌فرض تأمین (روز کاری)
          <input
            className={planningFieldClass}
            name="supply"
            inputMode="numeric"
            maxLength={3}
            defaultValue={calendar.defaultSupplyDays ?? ''}
          />
        </label>
        <label className="grid gap-1.5 text-sm font-medium">
          فاصله تأمین تا ارسال (روز کاری)
          <input
            className={planningFieldClass}
            name="dispatch"
            inputMode="numeric"
            maxLength={3}
            defaultValue={calendar.dispatchDays ?? ''}
          />
        </label>
      </div>
      <p className="text-xs text-[var(--admin-color-muted)]">
        خالی یعنی نامعلوم. صفر یعنی اولین روز کاری ممکن.
      </p>
      <fieldset className="space-y-2">
        <legend className="text-sm font-semibold">تعطیلی‌ها</legend>
        <div className="flex flex-wrap items-end gap-2">
          <DualCalendarPicker
            label="تاریخ تعطیلی"
            kind="date"
            value={newHoliday}
            onChange={setNewHoliday}
          />
          <Button
            variant="outline"
            disabled={!newHoliday || holidays.includes(newHoliday) || holidays.length >= 120}
            onClick={() => {
              setHolidays([...holidays, newHoliday].sort());
              setNewHoliday('');
            }}
          >
            افزودن تعطیلی
          </Button>
        </div>
        <ul className="flex flex-wrap gap-2">
          {holidays.map((day) => (
            <li key={day}>
              <Button
                variant="ghost"
                size="sm"
                aria-label={'حذف تعطیلی ' + formatPlanningDay(day)}
                onClick={() => setHolidays(holidays.filter((item) => item !== day))}
              >
                {formatPlanningDay(day)} ×
              </Button>
            </li>
          ))}
        </ul>
      </fieldset>
      {error && <Alert tone="danger">{error}</Alert>}
      <Button type="submit" loading={loading}>
        ذخیره تقویم
      </Button>
    </form>
  );
}
