'use client';

import { useState, type FormEvent } from 'react';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button, ButtonLink } from '@/components/ui/button';
import { formatAdminDateTime } from '@/lib/presentation/formatters';
import {
  issuanceLabels,
  readIssuanceState,
  type IssuanceMode,
  type IssuanceState,
} from '@/lib/reward-policies/growth-rollout';

const modes = ['LIVE', 'PAUSED', 'SHADOW'] as const satisfies readonly IssuanceMode[];
const modeDetails: Record<IssuanceMode, string> = {
  LIVE: 'اعتبار تازه طبق سیاست و تنظیمات پردازش صادر می‌شود.',
  PAUSED: 'صدور اعتبار تازه متوقف می‌شود و عملیات اعتبارهای قبلی ادامه دارد.',
  SHADOW: 'صدور تازه متوقف است و می‌توان نتیجهٔ سیاست را در شبیه‌ساز بررسی کرد.',
};
const modeTones = { LIVE: 'success', PAUSED: 'warning', SHADOW: 'info' } as const;

export function GrowthIssuanceForm({
  initial,
  canWrite,
}: {
  initial: IssuanceState;
  canWrite: boolean;
}) {
  const [state, setState] = useState(initial);
  const [selected, setSelected] = useState(initial.mode);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const [stale, setStale] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canWrite || busy || stale || state.mode === selected) return;
    setBusy(true);
    setError('');
    setSaved(false);
    try {
      const response = await fetch('/api/reward-policies/credit-issuance', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: selected, expectedVersion: state.version }),
      });
      if (response.status === 409) {
        setStale(true);
        setError('مدیر دیگری وضعیت صدور را به‌روز کرده است. وضعیت فعلی را بارگیری کنید.');
        return;
      }
      if (response.status === 401 || response.status === 403) {
        setError('برای تغییر وضعیت، نشست فعال و مجوز تغییر مالی لازم است.');
        return;
      }
      const next = response.ok ? readIssuanceState(await response.json()) : null;
      if (!next) throw new Error('Could not read credit issuance state.');
      setState(next);
      setSelected(next.mode);
      setSaved(true);
    } catch {
      setError('نتیجهٔ ذخیره مشخص نیست. وضعیت فعلی را بارگیری کنید.');
      setStale(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="space-y-5" onSubmit={submit}>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-lg bg-[var(--admin-color-surface-subtle)] p-3.5 text-sm">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-semibold">وضعیت فعلی</span>
          <Badge tone={modeTones[state.mode]} dot>
            {issuanceLabels[state.mode]}
          </Badge>
        </div>
        <p className="text-xs text-[var(--admin-color-muted)]">
          آخرین تغییر <time dateTime={state.changedAt}>{formatAdminDateTime(state.changedAt)}</time>
        </p>
      </div>
      {canWrite && (
        <div className="space-y-4">
          <fieldset disabled={busy || stale} className="min-w-0 disabled:opacity-60">
            <legend className="mb-2.5 text-sm font-bold">حالت صدور اعتبار</legend>
            <div className="grid gap-3 sm:grid-cols-3">
              {modes.map((mode) => (
                <label key={mode} className="min-w-0 cursor-pointer">
                  <input
                    type="radio"
                    name="credit-issuance-mode"
                    className="peer sr-only"
                    value={mode}
                    checked={selected === mode}
                    onChange={() => setSelected(mode)}
                    aria-labelledby={'issuance-label-' + mode}
                    aria-describedby={'issuance-details-' + mode}
                  />
                  <span className="flex h-full min-h-24 flex-col gap-2 rounded-lg border border-[var(--admin-color-border)] p-3 peer-checked:border-[var(--admin-color-primary)] peer-checked:bg-[var(--admin-color-primary-soft)] peer-focus-visible:shadow-[var(--admin-focus-ring)]">
                    <span id={'issuance-label-' + mode} className="text-sm font-bold">
                      {issuanceLabels[mode]}
                    </span>
                    <span
                      id={'issuance-details-' + mode}
                      className="text-xs leading-5 text-[var(--admin-color-muted)]"
                    >
                      {modeDetails[mode]}
                    </span>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
          <Button type="submit" loading={busy} disabled={stale || selected === state.mode}>
            ثبت وضعیت صدور
          </Button>
          {error && (
            <Alert
              tone="danger"
              action={
                stale ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => window.location.reload()}
                  >
                    بارگیری وضعیت
                  </Button>
                ) : undefined
              }
            >
              {error}
            </Alert>
          )}
          {saved && !error && <Alert tone="success">وضعیت صدور ثبت شد.</Alert>}
        </div>
      )}
      {state.mode !== 'LIVE' && (
        <ButtonLink href="/reward-policies/simulator" size="sm" variant="outline">
          بررسی سیاست در شبیه‌ساز
        </ButtonLink>
      )}
    </form>
  );
}
