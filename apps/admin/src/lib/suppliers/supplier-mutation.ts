export function apiError(payload: unknown): string {
  const translations: Record<string, string> = {
    'Another supplier already uses this code.': 'این کد قبلاً برای تأمین‌کننده دیگری ثبت شده است.',
    'Supplier was not found.': 'تأمین‌کننده پیدا نشد یا دیگر در دسترس نیست.',
    'Product was not found.': 'محصول پیدا نشد یا دیگر در دسترس نیست.',
    'Supplier fields cannot be blank.': 'فیلدهای مشخصات تأمین‌کننده نمی‌توانند خالی باشند.',
    'Supplier source was not found.': 'وب‌سایت تأمین‌کننده پیدا نشد یا دیگر در دسترس نیست.',
    'Supplier source name is required.': 'نام وب‌سایت تأمین‌کننده الزامی است.',
    'This supplier already has a source for the same hostname.':
      'این دامنه قبلاً برای همین تأمین‌کننده ثبت شده است.',
    'Custom crawler sources require an adapter key.': 'کلید آداپتر اختصاصی الزامی است.',
    'Supplier source URL is invalid.': 'نشانی سایت معتبر نیست.',
    'Supplier source must use a public HTTP or HTTPS hostname.':
      'نشانی سایت باید یک دامنه عمومی معتبر با HTTP یا HTTPS باشد.',
  };
  if (typeof payload === 'object' && payload !== null) {
    const value = payload as Record<string, unknown>;
    if (typeof value.message === 'string') return translations[value.message] ?? value.message;
    if (Array.isArray(value.message)) return value.message.join('، ');
    const nested = value.error as Record<string, unknown> | undefined;
    if (typeof nested?.message === 'string') return translations[nested.message] ?? nested.message;
  }
  return 'عملیات تأمین‌کننده انجام نشد. دوباره تلاش کنید.';
}

export async function requestJson(path: string, method: 'POST' | 'PATCH' | 'PUT', body: unknown) {
  const response = await fetch(path, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const payload = (await response.json().catch(() => null)) as unknown;
  if (!response.ok) throw new Error(apiError(payload));
  return payload;
}
