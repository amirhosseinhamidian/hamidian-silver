'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/form-control';
import { FormField } from '@/components/ui/form-field';
import { referralPolicyResponse } from '@/lib/reward-policies/referral-reward-policy';
import type { RiskCase } from '@/lib/reward-policies/referral-risk';

const choices = [
  { value: 'ALLOW', label: 'تأیید پاداش', tone: 'text-[var(--admin-color-success)]' },
  { value: 'HOLD', label: 'ادامهٔ تعلیق', tone: 'text-[var(--admin-color-warning)]' },
  { value: 'REJECT', label: 'رد پاداش', tone: 'text-[var(--admin-color-danger)]' },
] as const;

export function ReferralRiskReviewForm({
  caseId,
  revision,
  preserveCaseHref,
}: Readonly<{ caseId: string; revision: number; preserveCaseHref?: string }>) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || saved) return;
    const data = new FormData(event.currentTarget);
    const action = data.get('action');
    const reason = String(data.get('reason') ?? '').trim();
    if (reason.length < 3) {
      setError('دلیل تصمیم را وارد کنید.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const response = await fetch(`/api/referral-risk/review-${caseId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ expectedRevision: revision, action, reason }),
      });
      await referralPolicyResponse<RiskCase>(response);
      setSaved(true);
      if (preserveCaseHref) router.replace(preserveCaseHref, { scroll: false });
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'ثبت تصمیم انجام نشد.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={(event) => void submit(event)} className="space-y-4">
      <fieldset disabled={busy || saved} className="space-y-4">
        <fieldset>
          <legend className="mb-2 text-sm font-bold">تصمیم مدیر</legend>
          <div className="grid gap-2 min-[400px]:grid-cols-3">
            {choices.map(({ value, label, tone }) => (
              <label
                key={value}
                className={`flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-[var(--admin-color-border)] px-2.5 py-2 text-xs font-bold has-checked:border-current has-checked:bg-[var(--admin-color-surface-subtle)] ${tone}`}
              >
                <input
                  type="radio"
                  name="action"
                  value={value}
                  required
                  className="accent-current"
                />
                {label}
              </label>
            ))}
          </div>
        </fieldset>
        <FormField id="risk-review-reason" label="دلیل تصمیم برای حسابرسی" required>
          {(props) => <Textarea {...props} name="reason" required maxLength={250} minLength={3} />}
        </FormField>
        <Button type="submit" loading={busy}>
          ثبت تصمیم
        </Button>
      </fieldset>
      {saved && <Alert tone="success">تصمیم ثبت شد.</Alert>}
      {error && <Alert tone="danger">{error}</Alert>}
    </form>
  );
}
