'use client';

import { useEffect, useState } from 'react';
import type { components } from '@hamidian/contracts';
import { formatTomanPrice } from '@/lib/catalog/presentation';

export function CheckoutClubNotices({ rewardRequest }: { rewardRequest: string | null }) {
  const [reward, setReward] = useState<{ request: string; amount: number }>();
  const [introduce, setIntroduce] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    void fetch('/api/referrals', { cache: 'no-store', signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) return;
        const data: components['schemas']['ReferralOverviewDto'] = await response.json();
        if (!controller.signal.aborted) {
          setIntroduce(
            data.enabled === true &&
              data.referrerEligible === false &&
              data.hasPriorPurchase === false,
          );
        }
      })
      .catch(() => {});
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!rewardRequest) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void fetch('/api/checkout/reward-estimate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: rewardRequest,
        signal: controller.signal,
      })
        .then(async (response) => {
          if (!response.ok) return;
          const data: components['schemas']['PurchaseRewardEstimateDto'] = await response.json();
          const amount = data.estimatedRewardToman ?? 0;
          if (!controller.signal.aborted && Number.isSafeInteger(amount) && amount > 0) {
            setReward({ request: rewardRequest, amount });
          }
        })
        .catch(() => {});
    }, 200);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [rewardRequest]);

  const amount = reward?.request === rewardRequest ? reward?.amount : undefined;
  return (
    <>
      {amount ? (
        <p className="rounded-[var(--sf-radius-md)] bg-emerald-50 px-3 py-2 text-xs leading-6 text-emerald-900">
          اعتبار تقریبی این خرید برای سفارش بعدی <strong>{formatTomanPrice(amount)}</strong> است.
        </p>
      ) : null}
      {introduce && (
        <p className="rounded-[var(--sf-radius-md)] bg-amber-50 px-3 py-2 text-xs leading-6 text-amber-950">
          پس از پرداخت و تحویل اولین خرید واجد شرایط، می‌توانید با معرفی دوستان اعتبار بگیرید.
        </p>
      )}
    </>
  );
}
