'use client';

import type { components } from '@hamidian/contracts';
import { useEffect, useRef, useState } from 'react';

import { hasPayableReservation } from '@/components/account/account-order-presentation';
import type { CustomerOrder } from '@/components/account/account-types';
import { readResponseError } from '@/components/account/account-types';
import { Button } from '@/components/ui/button';

type PaymentInitiationResponse = components['schemas']['PaymentInitiationResponseDto'];

type RetryOrderPaymentButtonProps = Readonly<{
  orderId: string;
  reservationExpiresAt: string;
  redirectToPayment?: (paymentUrl: string) => void;
  onUnavailable?: () => void;
}>;

function validPaymentUrl(value: string | undefined): string | null {
  if (!value) return null;

  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.toString() : null;
  } catch {
    return null;
  }
}

export function RetryOrderPaymentButton({
  orderId,
  reservationExpiresAt,
  onUnavailable,
  redirectToPayment = (paymentUrl) => window.location.assign(paymentUrl),
}: RetryOrderPaymentButtonProps) {
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [isError, setIsError] = useState(false);
  const expiresAt = Date.parse(reservationExpiresAt);
  const [now, setNow] = useState(Date.now);
  const paymentLocked = useRef(false);
  const [unavailable, setUnavailable] = useState(false);
  const reservationExpired = !Number.isFinite(expiresAt) || expiresAt <= now;
  const seconds = Math.max(0, Math.ceil((expiresAt - now) / 1000));

  useEffect(() => {
    if (reservationExpired) return;
    const timer = window.setTimeout(
      () => setNow(Date.now()),
      Math.min(1000, Math.max(1, expiresAt - Date.now())),
    );
    return () => window.clearTimeout(timer);
  }, [expiresAt, reservationExpired, now]);

  async function retryPayment() {
    if (paymentLocked.current || unavailable) return;
    if (!Number.isFinite(expiresAt) || expiresAt <= Date.now()) {
      setNow(Date.now());
      return;
    }

    paymentLocked.current = true;
    setLoading(true);
    setMessage(null);
    setIsError(false);

    try {
      const orderResponse = await fetch(`/api/orders/${encodeURIComponent(orderId)}`, {
        cache: 'no-store',
      });
      if (!orderResponse.ok) {
        setIsError(true);
        setMessage(await readResponseError(orderResponse));
        return;
      }
      const order = (await orderResponse.json()) as CustomerOrder;
      if (order.id !== orderId || !hasPayableReservation(order, Date.now())) {
        setUnavailable(true);
        setMessage('وضعیت سفارش تغییر کرده است. آخرین وضعیت را در جزئیات سفارش بررسی کنید.');
        onUnavailable?.();
        return;
      }

      const response = await fetch('/api/checkout/payment', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          orderId,
          idempotencyKey: crypto.randomUUID(),
          resumeExisting: true,
        }),
      });

      if (!response.ok) {
        setIsError(true);
        setMessage(await readResponseError(response));
        return;
      }

      const payment = (await response.json()) as PaymentInitiationResponse;
      if (payment.alreadyPaid || payment.reconciled) {
        setUnavailable(true);
        setMessage('پرداخت این سفارش قبلاً تأیید شده است. صفحه را دوباره بارگذاری کنید.');
        return;
      }
      if (payment.reconciliationRequired) {
        setUnavailable(true);
        setMessage('نتیجه پرداخت در حال بررسی است. تا مشخص‌شدن وضعیت، پرداخت را تکرار نکنید.');
        return;
      }

      const paymentUrl = validPaymentUrl(payment.paymentUrl);
      if (!paymentUrl) {
        setIsError(true);
        setMessage('درگاه پرداخت آدرس انتقال معتبری برنگرداند.');
        return;
      }

      redirectToPayment(paymentUrl);
    } catch {
      setIsError(true);
      setMessage('ارتباط با سرویس پرداخت برقرار نشد. دوباره تلاش کنید.');
    } finally {
      paymentLocked.current = false;
      setLoading(false);
    }
  }

  if (reservationExpired) {
    return (
      <p className="text-sm leading-7 text-[var(--sf-color-muted)]">
        مهلت پرداخت این سفارش به پایان رسیده است. برای خرید، کالاها را دوباره به سبد اضافه کنید.
      </p>
    );
  }

  return (
    <div>
      {!unavailable && (
        <>
          <p className="mb-2 text-sm text-[var(--sf-color-muted)]">
            رزرو تا{' '}
            <bdi dir="ltr" role="timer">
              {new Intl.NumberFormat('fa-IR', { minimumIntegerDigits: 2 }).format(
                Math.floor(seconds / 60),
              )}
              :{new Intl.NumberFormat('fa-IR', { minimumIntegerDigits: 2 }).format(seconds % 60)}
            </bdi>
          </p>
          <Button type="button" className="w-full" loading={loading} onClick={retryPayment}>
            پرداخت سفارش
          </Button>
        </>
      )}
      {message ? (
        <p
          role={isError ? 'alert' : 'status'}
          className={`mt-3 text-xs leading-6 ${isError ? 'text-red-700' : 'text-[var(--sf-color-muted)]'}`}
        >
          {message}
        </p>
      ) : null}
    </div>
  );
}
