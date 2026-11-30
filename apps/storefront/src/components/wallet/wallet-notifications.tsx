'use client';

import type { components } from '@hamidian/contracts';
import { useEffect, useState, type FormEvent } from 'react';
import { FiCheck } from 'react-icons/fi';
import { Button } from '@/components/ui/button';
import { formatTomanPrice } from '@/lib/catalog/presentation';
import { formatWalletDate } from '@/lib/wallet/wallet-presentation';

const path = '/api/wallet/notifications';
const persianNumber = new Intl.NumberFormat('fa-IR');

type Notifications = components['schemas']['WalletCustomerNotificationsDto'];

function PreferenceCheckbox({
  name,
  label,
  defaultChecked,
  disabled,
}: {
  name: string;
  label: string;
  defaultChecked: boolean;
  disabled: boolean;
}) {
  return (
    <label className="flex items-start gap-2">
      <span className="relative mt-0.5 inline-flex size-[18px] shrink-0">
        <input
          type="checkbox"
          name={name}
          defaultChecked={defaultChecked}
          disabled={disabled}
          className="
            peer size-full cursor-pointer appearance-none rounded-[3px] border
            border-[var(--sf-color-muted)] bg-[var(--sf-color-canvas)]
            checked:border-[var(--sf-color-ink)] checked:bg-[var(--sf-color-ink)]
            focus-visible:outline-2 focus-visible:outline-offset-2
            focus-visible:outline-[var(--sf-color-ink)]
            disabled:cursor-not-allowed disabled:opacity-50 forced-colors:appearance-auto
          "
        />
        <FiCheck
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 hidden size-full p-0.5 text-[var(--sf-color-inverse)] peer-checked:block forced-colors:invisible"
        />
      </span>
      <span>{label}</span>
    </label>
  );
}

export function WalletNotifications({
  refreshKey,
  reminderOnly = false,
}: Readonly<{ refreshKey: number; reminderOnly?: boolean }>) {
  const [loaded, setLoaded] = useState<{ key: number; data: Notifications | null }>();
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<'saved' | 'error'>();
  useEffect(() => {
    const controller = new AbortController();
    void fetch(path, { cache: 'no-store', signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error('Wallet notifications unavailable');
        const data = (await response.json()) as Notifications;
        if (!controller.signal.aborted) setLoaded({ key: refreshKey, data });
      })
      .catch(() => {
        if (!controller.signal.aborted) setLoaded({ key: refreshKey, data: null });
      });
    return () => controller.abort();
  }, [refreshKey]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setSaving(true);
    setFeedback(undefined);
    try {
      const response = await fetch(path, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          activationSmsEnabled: form.has('activationSmsEnabled'),
          expiryInAppEnabled: form.has('expiryInAppEnabled'),
        }),
      });
      if (!response.ok) throw new Error('Wallet preferences unavailable');
      const data = (await response.json()) as Notifications;
      setLoaded((existing) =>
        existing?.key === refreshKey ? { key: refreshKey, data } : existing,
      );
      setFeedback('saved');
    } catch {
      setFeedback('error');
    } finally {
      setSaving(false);
    }
  }

  const data = loaded?.key === refreshKey ? loaded.data : undefined;
  const noticeDays = data?.expiryNoticeDays;
  const expiryLabel =
    noticeDays === 7
      ? 'یادآوری انقضای اعتبار یک هفته مانده به پایان آن'
      : typeof noticeDays === 'number'
        ? `یادآوری انقضای اعتبار ${persianNumber.format(noticeDays)} روز مانده به پایان آن`
        : 'یادآوری انقضای اعتبار';
  const reminder = data?.expiryReminder;
  const expiryNotice = reminder ? (
    <div role="status" className="space-y-1 text-sm">
      <p className="font-semibold">
        {reminder.urgent ? 'انقضای اعتبار نزدیک است' : 'یادآوری انقضای اعتبار'}
      </p>
      <p>
        {formatTomanPrice(reminder.amountToman)} تا{' '}
        <time dateTime={reminder.expiresAt}>{formatWalletDate(reminder.expiresAt)}</time> قابل مصرف
        است.
      </p>
    </div>
  ) : null;
  if (reminderOnly) return expiryNotice;

  return (
    <section
      aria-labelledby="wallet-notifications-heading"
      className="space-y-3 rounded-sm border border-[var(--sf-color-border)] p-4"
    >
      <h3 id="wallet-notifications-heading" className="text-lg font-bold">
        اعلان‌های کیف پول
      </h3>
      {data === undefined && (
        <p role="status" className="text-sm">
          در حال دریافت اعلان‌ها…
        </p>
      )}
      {data === null && (
        <p role="alert" className="text-sm">
          دریافت تنظیمات اعلان انجام نشد.
        </p>
      )}
      {data && (
        <>
          {expiryNotice}
          <form key={refreshKey} onSubmit={save} className="space-y-3 text-sm">
            <PreferenceCheckbox
              name="activationSmsEnabled"
              label="پیامک فعال‌شدن اعتبار"
              defaultChecked={data.activationSmsEnabled}
              disabled={saving}
            />
            {!data.smsAvailable && <p>ارسال پیامک فعال‌سازی در حال حاضر غیرفعال است.</p>}
            <PreferenceCheckbox
              name="expiryInAppEnabled"
              label={expiryLabel}
              defaultChecked={data.expiryInAppEnabled}
              disabled={saving}
            />
            {!data.expiryReminderAvailable && <p>یادآوری انقضا در حال حاضر غیرفعال است.</p>}
            <Button type="submit" variant="outline" loading={saving} disabled={saving}>
              ذخیرهٔ تنظیمات اعلان
            </Button>
            {feedback === 'saved' && <p role="status">تنظیمات اعلان ذخیره شد.</p>}
            {feedback === 'error' && <p role="alert">ذخیرهٔ تنظیمات اعلان انجام نشد.</p>}
          </form>
        </>
      )}
    </section>
  );
}
