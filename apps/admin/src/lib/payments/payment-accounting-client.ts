import { formatCalendarDay, readCalendarValue } from '@/lib/presentation/dual-calendar';
import { toAsciiDigits } from '@/lib/presentation/formatters';

export function paymentTehranTimestamp(value: string) {
  const date = readCalendarValue(value, 'date-time');
  return date ? `${formatCalendarDay(date.day, 'gregory')}T${date.time}:00+03:30` : '';
}

export function exactPaymentAmount(value: string) {
  const digits = toAsciiDigits(value.trim());
  const whole = /^\d{1,3}(?:[٬,]\d{3})+$/.test(digits) ? digits.replace(/[٬,]/g, '') : digits;
  return /^(0|[1-9]\d{0,18})$/.test(whole) ? whole : null;
}

export async function requestPaymentAccounting<T>(path: string, data?: object): Promise<T> {
  const response = await fetch(path, {
    cache: 'no-store',
    ...(data
      ? {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(data),
        }
      : {}),
  });
  const result = await response.json();
  if (!response.ok) {
    const message = result?.error?.message ?? result?.message;
    if (typeof message === 'string' && /[آ-ی]/.test(message)) throw new Error(message);
    throw new Error(
      response.status === 403 ? 'دسترسی لازم را ندارید.' : 'عملیات پرداخت انجام نشد.',
    );
  }
  return result as T;
}
