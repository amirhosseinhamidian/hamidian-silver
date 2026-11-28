'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Alert } from '@/components/ui/alert';
import { Button, ButtonLink } from '@/components/ui/button';
import { formatAdminDateTime } from '@/lib/presentation/formatters';
import { referralPolicyResponse } from '@/lib/reward-policies/referral-reward-policy';

export function PurchasePolicyPublish({
  version,
  effectiveAt,
}: Readonly<{ version: number; effectiveAt: string | null }>) {
  const router = useRouter();
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState('');

  async function publish() {
    if (!confirmed || busy || saved) return;
    setBusy(true);
    setError('');
    try {
      const response = await fetch(`/api/reward-policies/${version}/publish`, { method: 'POST' });
      await referralPolicyResponse(response);
      setSaved(true);
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'انتشار سیاست انجام نشد.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-4 space-y-3">
      <ButtonLink
        href={`/reward-policies/simulator?version=${version}`}
        variant="outline"
        size="sm"
      >
        شبیه‌سازی این پیش‌نویس
      </ButtonLink>
      {saved ? (
        <Alert tone="success">نسخه منتشر شد.</Alert>
      ) : (
        <div className="space-y-2">
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={confirmed}
              disabled={busy}
              onChange={(event) => setConfirmed(event.currentTarget.checked)}
            />
            {effectiveAt
              ? `همین نسخه از ${formatAdminDateTime(effectiveAt)} اثر بگذارد.`
              : 'همین نسخه بلافاصله پس از انتشار اثر بگذارد.'}
          </label>
          <Button type="button" disabled={!confirmed} loading={busy} onClick={() => void publish()}>
            انتشار نسخه
          </Button>
        </div>
      )}
      {error && <Alert tone="danger">{error}</Alert>}
    </div>
  );
}
