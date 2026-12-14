export function catalogCreationBody(fields: Record<string, unknown>): string {
  return JSON.stringify({ ...fields, idempotencyKey: globalThis.crypto.randomUUID() });
}

export function needsCatalogCreationRetry(status: number): boolean {
  return status >= 500 || status === 408;
}

export async function loadSkuSuggestions(count: number): Promise<string[]> {
  const response = await fetch('/api/catalog/variant-sku-suggestions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ count }),
  });
  const result = await response.json().catch(() => null);
  const codes: unknown = result?.skus;
  if (
    !response.ok ||
    !Array.isArray(codes) ||
    codes.length !== count ||
    codes.some((value: unknown) => typeof value !== 'string' || !/^HJ-[A-Z0-9]{12}$/u.test(value))
  ) {
    throw new Error('پیش‌نمایش SKU دریافت نشد. می‌توانید ثبت خودکار را ادامه دهید.');
  }
  return codes as string[];
}
