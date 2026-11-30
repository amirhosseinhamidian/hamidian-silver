'use client';

import { useEffect, useRef } from 'react';
import { AUTHENTICATION_SUCCEEDED_EVENT } from '@/lib/auth/events';
import type { ReferralLinkResult } from '@/lib/referrals/presentation';

async function submitInvite(code: string): Promise<ReferralLinkResult | null> {
  const response = await fetch('/api/referrals/link', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code }),
    keepalive: true,
  });
  return response.ok ? ((await response.json()) as ReferralLinkResult) : null;
}

export function ReferralLanding({ code }: { code: string }) {
  const capture = useRef<Promise<ReferralLinkResult | null> | null>(null);

  useEffect(() => {
    const landing = new URL(window.location.href);
    if (landing.pathname !== '/' || landing.searchParams.get('ref') !== code) return;

    const lifecycle = new AbortController();
    let signedInDuringCapture = false;
    window.addEventListener(
      AUTHENTICATION_SUCCEEDED_EVENT,
      () => {
        signedInDuringCapture = true;
      },
      { signal: lifecycle.signal },
    );

    capture.current ??= submitInvite(code);
    void capture.current
      .then(async (result) => {
        if (lifecycle.signal.aborted || !result) return;
        if (result.status !== 'registered' && result.status !== 'pending') return;
        if (window.location.href === landing.href) {
          landing.searchParams.delete('ref');
          window.history.replaceState(window.history.state, '', landing.href);
        }
        // Login can finish before the referral cookie reaches the browser.
        if (result.status === 'pending' && signedInDuringCapture) await submitInvite(code);
      })
      .catch(() => {})
      .finally(() => lifecycle.abort());
    return () => lifecycle.abort();
  }, [code]);

  return null;
}
