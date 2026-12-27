'use client';

import type { components } from '@hamidian/contracts';
import { useEffect, useState, type FormEvent } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button, ButtonLink } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { FormField } from '@/components/ui/form-field';
import { Textarea } from '@/components/ui/form-control';
import { DualCalendarPicker } from '@/components/ui/dual-calendar-picker';
import { Select } from '@/components/ui/select';
import { formatAdminInteger } from '@/lib/presentation/formatters';
import { paymentTehranTimestamp } from '@/lib/payments/payment-accounting-client';

type Settings = components['schemas']['AdminStoreMaintenanceDto'];
type Mode = Settings['mode'];
const endpoint = '/api/site-settings/maintenance';
const modes: { value: Mode; label: string }[] = [
  { value: 'NORMAL', label: 'عادی' },
  { value: 'DRAIN', label: 'توقف سفارش و پرداخت تازه' },
  { value: 'MAINTENANCE', label: 'تعمیرات فروشگاه' },
];

function calendarInputValue(value: string | null) {
  if (!value) return '';
  const parts = new Intl.DateTimeFormat('fa-IR-u-ca-persian-nu-latn', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Tehran',
    hourCycle: 'h23',
  }).formatToParts(new Date(value));
  const byType = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${byType.year}/${byType.month}/${byType.day} ${byType.hour}:${byType.minute}`;
}

async function requestSettings(
  signal?: AbortSignal,
  input?: components['schemas']['UpdateStoreMaintenanceDto'],
) {
  const response = await fetch(endpoint, {
    cache: 'no-store',
    signal,
    ...(input
      ? {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(input),
        }
      : {}),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data?.error?.message ?? 'دریافت یا ذخیرهٔ تنظیمات انجام نشد.');
  return data as Settings;
}

export function StoreMaintenanceView({
  canWrite,
  canReadAudit,
}: {
  canWrite: boolean;
  canReadAudit: boolean;
}) {
  const [settings, setSettings] = useState<Settings>();
  const [mode, setMode] = useState<Mode>('NORMAL');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [working, setWorking] = useState(false);
  const [loadKey, reload] = useState(0);

  useEffect(() => {
    const abort = new AbortController();
    void requestSettings(abort.signal).then(
      (value) => {
        if (abort.signal.aborted) return;
        setSettings(value);
        setMode(value.mode);
      },
      () => {
        if (!abort.signal.aborted) setError('دریافت وضعیت تعمیرات انجام نشد.');
      },
    );
    return () => abort.abort();
  }, [loadKey]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!settings || working || !canWrite) return;
    const data = new FormData(event.currentTarget);
    setWorking(true);
    setError('');
    setNotice('');
    try {
      const saved = await requestSettings(undefined, {
        mode,
        websiteOrdersPaused: data.has('websiteOrdersPaused'),
        newPaymentsPaused: data.has('newPaymentsPaused'),
        socialOrdersPaused: data.has('socialOrdersPaused'),
        message: String(data.get('message') ?? '').trim() || null,
        until: paymentTehranTimestamp(String(data.get('until') ?? '')) || null,
        revision: settings.revision,
      });
      setSettings(saved);
      setMode(saved.mode);
      setNotice('تنظیمات تعمیرات ذخیره شد.');
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : 'ذخیرهٔ وضعیت تعمیرات انجام نشد.');
    } finally {
      setWorking(false);
    }
  }

  function refresh() {
    setError('');
    setNotice('');
    setSettings(undefined);
    reload((value) => value + 1);
  }

  return (
    <div className="space-y-4">
      {error && <Alert tone="danger">{error}</Alert>}
      {notice && <Alert tone="success">{notice}</Alert>}
      <Card title="پرداخت‌ها و رزروهای باز">
        <div className="space-y-3">
          {settings ? (
            <>
              <p>
                {formatAdminInteger(settings.openPaymentAttempts)} تلاش پرداخت باز ·{' '}
                {formatAdminInteger(settings.activeReservations)} رزرو فعال
              </p>
              <p>
                {settings.canStopDatabase
                  ? 'پرداخت و رزرو باز ثبت نشده است. توقف پایگاه از رویهٔ عملیات انجام می‌شود.'
                  : 'پیش از توقف پایگاه، ثبت‌های جدید را ببندید و نتیجهٔ پرداخت‌ها و رزروهای باز را مشخص کنید.'}
              </p>
            </>
          ) : (
            !error && <p role="status">در حال دریافت وضعیت…</p>
          )}
          <Button variant="outline" disabled={working} onClick={refresh}>
            بازخوانی وضعیت
          </Button>
          {canReadAudit && (
            <ButtonLink href="/audit" variant="ghost">
              تاریخچهٔ تغییرات
            </ButtonLink>
          )}
        </div>
      </Card>
      {settings && (
        <Card title="تنظیمات فروشگاه">
          <form key={settings.revision} className="space-y-4" onSubmit={submit}>
            <fieldset disabled={!canWrite || working} className="grid gap-4">
              <FormField id="store-maintenance-mode" label="حالت فروشگاه">
                {(control) => (
                  <Select
                    {...control}
                    options={modes}
                    value={mode}
                    disabled={!canWrite || working}
                    onValueChange={(value) => setMode(value as Mode)}
                  />
                )}
              </FormField>
              {mode !== 'NORMAL' && (
                <p className="text-sm">
                  در این حالت سفارش سایت، سفارش سوشال و پرداخت تازه متوقف‌اند. بازگشت از درگاه و
                  بررسی پرداخت‌های قبلی ادامه دارد.
                </p>
              )}
              <div className="grid gap-3 sm:grid-cols-2">
                <Checkbox
                  name="websiteOrdersPaused"
                  label="توقف ثبت سفارش سایت در حالت عادی"
                  defaultChecked={settings.websiteOrdersPaused}
                />
                <Checkbox
                  name="newPaymentsPaused"
                  label="توقف شروع پرداخت در حالت عادی"
                  defaultChecked={settings.newPaymentsPaused}
                />
                <Checkbox
                  name="socialOrdersPaused"
                  label="توقف ثبت سفارش سوشال در حالت عادی"
                  defaultChecked={settings.socialOrdersPaused}
                />
              </div>
              <FormField id="store-maintenance-message" label="پیام عمومی فروشگاه">
                {(control) => (
                  <Textarea
                    {...control}
                    name="message"
                    rows={3}
                    maxLength={500}
                    defaultValue={settings.message ?? ''}
                  />
                )}
              </FormField>
              <DualCalendarPicker
                name="until"
                kind="date-time"
                label="زمان تقریبی بازگشت (اختیاری)"
                defaultValue={calendarInputValue(settings.until)}
              />
            </fieldset>
            {canWrite && (
              <Button type="submit" loading={working} disabled={working}>
                ذخیرهٔ تنظیمات
              </Button>
            )}
          </form>
        </Card>
      )}
    </div>
  );
}
