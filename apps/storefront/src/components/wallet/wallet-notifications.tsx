'use client';

import type { components } from '@hamidian/contracts';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { FiCheck } from 'react-icons/fi';
import { Button } from '@/components/ui/button';
import { formatTomanPrice } from '@/lib/catalog/presentation';
import { formatWalletDate } from '@/lib/wallet/wallet-presentation';

const path = '/api/wallet/notifications';
const persianNumber = new Intl.NumberFormat('fa-IR');

type Notifications = components['schemas']['WalletCustomerNotificationsDto'];
type ExpiryReminder = NonNullable<Notifications['expiryReminder']>;

const activityTitles: Record<Notifications['activity'][number]['kind'], string> = {
  GRANT: 'پاداش صادر شد',
  ACTIVATE: 'اعتبار فعال شد',
  CAPTURE: 'اعتبار در سفارش مصرف شد',
  EXPIRE: 'اعتبار منقضی شد',
  REVOKE_GRANT: 'پاداش اصلاح یا لغو شد',
  REVERSE_CAPTURE: 'بازگشت اعتبار ثبت شد',
};

function remainingTime(milliseconds: number) {
  const minutes = Math.floor(milliseconds / 60_000);
  if (minutes < 1) return 'کمتر از یک دقیقه';
  const values = [
    [Math.floor(minutes / 1440), 'روز'],
    [Math.floor((minutes % 1440) / 60), 'ساعت'],
    [minutes % 60, 'دقیقه'],
  ] as const;
  return values
    .filter(([amount]) => amount > 0)
    .map(([amount, unit]) => `${persianNumber.format(amount)} ${unit}`)
    .join(' و ');
}

function WalletExpiryNotice({
  reminder,
  onExpire,
}: {
  reminder: ExpiryReminder;
  onExpire: () => void;
}) {
  const expiresAt = Date.parse(reminder.expiresAt);
  const [remaining, setRemaining] = useState(() =>
    Math.max(0, Math.min(reminder.remainingMilliseconds ?? Infinity, expiresAt - Date.now())),
  );
  useEffect(() => {
    if (!Number.isFinite(expiresAt)) return;
    const clientDeadline = Math.min(
      expiresAt,
      Date.now() + (reminder.remainingMilliseconds ?? Infinity),
    );
    let timer: number;
    function tick() {
      const next = Math.max(0, clientDeadline - Date.now());
      setRemaining(next);
      if (next > 0) timer = window.setTimeout(tick, Math.min(next, 60_000));
      else onExpire();
    }
    const initial = clientDeadline - Date.now();
    if (initial <= 0) return;
    timer = window.setTimeout(tick, Math.min(initial, 60_000));
    return () => window.clearTimeout(timer);
  }, [expiresAt, onExpire, reminder.remainingMilliseconds]);
  if (!Number.isFinite(remaining) || remaining <= 0) return null;
  return (
    <div className="space-y-1 rounded-sm border border-amber-200 bg-amber-50 p-3 text-sm leading-6 text-amber-950">
      <p className="font-semibold" role="status">
        {reminder.urgent ? 'انقضای اعتبار نزدیک است' : 'یادآوری انقضای اعتبار'}
      </p>
      <p>
        {formatTomanPrice(reminder.amountToman)} تا{' '}
        <time dateTime={reminder.expiresAt}>{formatWalletDate(reminder.expiresAt)}</time> قابل مصرف
        است.
      </p>
      <p className="text-xs">زمان باقی‌مانده {remainingTime(remaining)}</p>
    </div>
  );
}

function PreferenceCheckbox({
  name,
  label,
  defaultChecked,
  disabled,
  description,
}: {
  name: string;
  label: string;
  defaultChecked: boolean;
  disabled: boolean;
  description?: string;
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
      <span>
        {label}
        {description && (
          <span className="mt-1 block text-xs text-[var(--sf-color-muted)]">{description}</span>
        )}
      </span>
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
  const [expiryRevision, setExpiryRevision] = useState(0);
  const refreshExpiredReminder = useCallback(
    () => setExpiryRevision((revision) => revision + 1),
    [],
  );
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
  }, [refreshKey, expiryRevision]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    if (!data || saving) return;
    setSaving(true);
    setFeedback(undefined);
    try {
      const response = await fetch(path, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          activationSmsEnabled: data.smsAvailable
            ? form.has('activationSmsEnabled')
            : data.activationSmsEnabled,
          expiryInAppEnabled: data.expiryReminderAvailable
            ? form.has('expiryInAppEnabled')
            : data.expiryInAppEnabled,
          ...(data.expirySmsAvailable && { expirySmsEnabled: form.has('expirySmsEnabled') }),
        }),
      });
      if (!response.ok) throw new Error('Wallet preferences unavailable');
      const updated = (await response.json()) as Notifications;
      setLoaded((existing) =>
        existing?.key === refreshKey ? { key: refreshKey, data: updated } : existing,
      );
      setFeedback('saved');
    } catch {
      setFeedback('error');
    } finally {
      setSaving(false);
    }
  }

  const data = loaded?.key === refreshKey ? loaded.data : undefined;
  const reminder = data?.expiryReminder;
  const expiryNotice = reminder ? (
    <WalletExpiryNotice
      key={reminder.expiresAt}
      reminder={reminder}
      onExpire={refreshExpiredReminder}
    />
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
          {Boolean(data.activity?.length) && (
            <ul
              aria-label="آخرین اعلان‌های کیف پول"
              className="divide-y divide-[var(--sf-color-border)] text-sm"
            >
              {data.activity.map((notice) => (
                <li key={notice.id} className="py-3">
                  <div className="flex flex-wrap justify-between gap-x-4 gap-y-1">
                    <p className="font-medium">{activityTitles[notice.kind]}</p>
                    <p>{formatTomanPrice(notice.amountToman)}</p>
                  </div>
                  <time
                    dateTime={notice.recordedAt}
                    className="mt-1 block text-xs text-[var(--sf-color-muted)]"
                  >
                    {formatWalletDate(notice.recordedAt)}
                  </time>
                  {notice.kind === 'REVERSE_CAPTURE' && notice.expiredToman > 0 && (
                    <p className="mt-1 text-xs">
                      {formatTomanPrice(notice.expiredToman)} از مبلغ برگشتی منقضی شده است.
                    </p>
                  )}
                </li>
              ))}
            </ul>
          )}
          <form key={refreshKey} onSubmit={save} className="space-y-3 text-sm">
            <PreferenceCheckbox
              name="activationSmsEnabled"
              label="پیامک هنگام فعال‌شدن اعتبار"
              defaultChecked={data.activationSmsEnabled}
              disabled={saving || !data.smsAvailable}
              description={
                data.smsAvailable ? undefined : 'ارسال پیامک فعال‌سازی در حال حاضر غیرفعال است.'
              }
            />
            <PreferenceCheckbox
              name="expiryInAppEnabled"
              label="یادآوری انقضای اعتبار در حساب کاربری"
              defaultChecked={data.expiryInAppEnabled}
              disabled={saving || !data.expiryReminderAvailable}
              description={
                data.expiryReminderAvailable
                  ? `از ${persianNumber.format(data.expiryNoticeDays)} روز مانده به انقضا در حساب نمایش داده می‌شود.`
                  : 'یادآوری در حساب کاربری در حال حاضر غیرفعال است.'
              }
            />
            <PreferenceCheckbox
              name="expirySmsEnabled"
              label="پیامک یادآوری انقضای اعتبار"
              defaultChecked={data.expirySmsEnabled ?? false}
              disabled={saving || !data.expirySmsAvailable}
              description={
                data.expirySmsAvailable
                  ? `${persianNumber.format(data.expirySmsNoticeDays)} روز مانده به انقضا ارسال می‌شود.`
                  : 'ارسال پیامک انقضا در حال حاضر غیرفعال است.'
              }
            />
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
