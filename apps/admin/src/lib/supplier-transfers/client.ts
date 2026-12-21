import type { components } from '@hamidian/contracts';

export type Transfer = components['schemas']['SupplierTransferDto'];
export type TransferDetail = components['schemas']['SupplierTransferDetailDto'];
export type TransferSupplier = components['schemas']['SupplierTransferSupplierDto'];
export type TransferDocument = components['schemas']['SupplierTransferDocumentDto'];
export type TransferList = components['schemas']['SupplierTransferListDto'];
export const transferEndpoint = '/api/finance/supplier-transfers';

export class TransferRequestError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export async function transferRequest<T>(path = '', init?: RequestInit): Promise<T> {
  const response = await fetch(`${transferEndpoint}${path}`, { cache: 'no-store', ...init });
  if (!response.ok) {
    const status = response.status;
    const message =
      status === 403
        ? 'مجوز لازم برای این عملیات را ندارید.'
        : status === 404
          ? 'رکورد یا مستند پیدا نشد.'
          : status === 409
            ? 'درخواست با سوابق واریزی سازگار نیست. مبلغ، تاریخ و نسخهٔ رکورد را بررسی کنید.'
            : status === 400 || status === 413
              ? 'مبلغ، تاریخ، حساب و اندازه یا نوع مستندات را بررسی کنید.'
              : 'ارتباط با بخش واریزی تأمین‌کنندگان برقرار نشد.';
    throw new TransferRequestError(status, message);
  }
  return response.json() as Promise<T>;
}

export function transferMutation<T>(path: string, method: 'POST' | 'PATCH', values: object) {
  return transferRequest<T>(path, {
    method,
    body: JSON.stringify(values),
    headers: { 'Content-Type': 'application/json' },
  });
}

export async function attachTransferFiles(id: string, category: string, files: readonly File[]) {
  if (!files.length) return;
  const form = new FormData();
  for (const file of files) form.append('files', file);
  await transferRequest(`/${id}/documents/${category}`, { method: 'POST', body: form });
}

export function transferError(error: unknown) {
  return error instanceof Error ? error.message : 'خواندن واریزی‌ها انجام نشد.';
}
