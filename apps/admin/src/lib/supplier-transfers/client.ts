import { requestFinanceResource } from '@/lib/finance/resource-client';
export { FinanceRequestError as TransferRequestError } from '@/lib/finance/resource-client';
import type { components } from '@hamidian/contracts';

export type Transfer = components['schemas']['SupplierTransferDto'];
export type TransferDetail = components['schemas']['SupplierTransferDetailDto'];
export type TransferSupplier = components['schemas']['SupplierTransferSupplierDto'];
export type TransferDocument = components['schemas']['SupplierTransferDocumentDto'];
export type TransferList = components['schemas']['SupplierTransferListDto'];
export const transferEndpoint = '/api/finance/supplier-transfers';

export function transferRequest<T>(path = '', init?: RequestInit) {
  return requestFinanceResource<T>(`${transferEndpoint}${path}`, init);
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
