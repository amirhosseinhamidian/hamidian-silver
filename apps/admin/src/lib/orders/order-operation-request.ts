export async function submitOrderOperation(
  path: string,
  data: unknown,
  method: 'PATCH' | 'POST' = 'PATCH',
): Promise<{ error?: string; changed?: number }> {
  try {
    const response = await fetch(path, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    const body = await response.json().catch(() => null);
    if (response.ok) return { changed: body?.changed };
    const message = body?.error?.message ?? body?.message;
    if (typeof message === 'string' && /[\u0600-\u06FF]/.test(message)) return { error: message };
    if (response.status === 403) return { error: 'دسترسی لازم را ندارید.' };
    if (response.status === 409)
      return { error: 'داده‌ها تغییر کرده‌اند. صفحه را تازه‌سازی کنید.' };
    return { error: 'ذخیره ناموفق بود. ورودی‌ها را بررسی و دوباره تلاش کنید.' };
  } catch {
    return { error: 'ارتباط با سرور برقرار نشد. دوباره تلاش کنید.' };
  }
}
