export async function submitOrderOperation(
  path: string,
  data: unknown,
  method: 'PATCH' | 'POST' = 'PATCH',
): Promise<{ error?: string; changed?: number; needsRefresh?: boolean }> {
  try {
    const response = await fetch(path, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    const body = await response.json().catch(() => null);
    if (response.ok) return { changed: body?.changed };
    const message = body?.error?.message ?? body?.message;
    const needsRefresh = response.status === 409 || response.status >= 500;
    if (typeof message === 'string' && /[\u0600-\u06FF]/.test(message))
      return { error: message, needsRefresh };
    if (response.status === 403) return { error: 'دسترسی لازم را ندارید.' };
    if (response.status === 409)
      return { error: 'داده‌ها تغییر کرده‌اند. صفحه را تازه‌سازی کنید.', needsRefresh };
    return { error: 'ذخیره ناموفق بود. ورودی‌ها را بررسی و دوباره تلاش کنید.', needsRefresh };
  } catch {
    return { error: 'ارتباط با سرور برقرار نشد. دوباره تلاش کنید.', needsRefresh: true };
  }
}
