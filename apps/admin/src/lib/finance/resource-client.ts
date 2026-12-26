export class FinanceRequestError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export async function requestFinanceResource<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, { cache: 'no-store', ...init });
  if (!response.ok) {
    const status = response.status;
    const message =
      status === 403
        ? 'مجوز لازم برای این عملیات را ندارید.'
        : status === 404
          ? 'رکورد یا مستند پیدا نشد.'
          : status === 409
            ? 'درخواست با سوابق مالی سازگار نیست. مبلغ، تاریخ و نسخهٔ رکورد را بررسی کنید.'
            : status === 400 || status === 413
              ? 'مبلغ، تاریخ، حساب و اندازه یا نوع مستندات را بررسی کنید.'
              : 'ارتباط با بخش مالی برقرار نشد.';
    throw new FinanceRequestError(status, message);
  }
  return response.json() as Promise<T>;
}
