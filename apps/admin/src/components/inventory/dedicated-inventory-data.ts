'use client';

import type { components } from '@hamidian/contracts';
import { useEffect, useState } from 'react';
import { toPersianDigits } from '@/lib/presentation/formatters';

type Schemas = components['schemas'];
export type DedicatedRow = Schemas['DedicatedStockRowDto'];
export type DedicatedLot = Schemas['DedicatedLotDto'];
export type DedicatedMovement = Schemas['DedicatedMovementDto'];
export type DedicatedOperation = Schemas['DedicatedManualStockOperation'];
export const dedicatedStockChangeChannel = 'hamidian-admin-dedicated-stock';
export const dedicatedEndpoint = '/api/inventory/dedicated';

export const dispositionOptions = [
  { value: 'AVAILABLE', label: 'آمادهٔ عرضه' },
  { value: 'HELD', label: 'نگهداری' },
] as const;

export const preferenceOptions = [
  { value: 'SUPPLIER', label: 'تأمین بیرونی' },
  { value: 'DEDICATED', label: 'اختصاصی گالری' },
] as const;

export function formatStockAmount(value: string | number | null, unit = '') {
  if (value === null) return 'نامشخص';
  const [integer, fraction] = String(value).split('.');
  return (
    new Intl.NumberFormat('fa-IR').format(BigInt(integer)) +
    (fraction ? '٫' + toPersianDigits(fraction) : '') +
    (unit ? ' ' + unit : '')
  );
}

class DedicatedRequestError extends Error {}

export async function requestDedicated<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(dedicatedEndpoint + url, { cache: 'no-store', ...init });
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as {
      error?: { message?: unknown };
    } | null;
    const detail = body?.error?.message;
    const message =
      response.status === 409
        ? 'موجودی یا تنظیمات تغییر کرده است. اطلاعات را دوباره بخوانید.'
        : response.status === 403
          ? 'مجوز لازم برای این عملیات را ندارید.'
          : response.status === 400 && typeof detail === 'string' && /[آ-ی]/.test(detail)
            ? detail
            : response.status === 400
              ? 'تعداد، وزن، عیار، مبلغ و دلیل گردش را بررسی کنید.'
              : 'خواندن یا ثبت موجودی اختصاصی ممکن نشد.';
    throw new DedicatedRequestError(message);
  }
  return response.json() as Promise<T>;
}

export function useDedicatedData<T>(url: string | null, revision: string | number = 0) {
  const key = url + ':' + revision;
  const [result, setResult] = useState<{ key: string; data: T | null }>();
  useEffect(() => {
    if (!url) return;
    const controller = new AbortController();
    void requestDedicated<T>(url, { signal: controller.signal })
      .then((data) => !controller.signal.aborted && setResult({ key, data }))
      .catch(() => !controller.signal.aborted && setResult({ key, data: null }));
    return () => controller.abort();
  }, [key, url]);
  return result?.key === key ? result.data : undefined;
}
