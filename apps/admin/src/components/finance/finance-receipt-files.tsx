'use client';

import { useId } from 'react';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/form-control';
import { requestFinanceResource } from '@/lib/finance/resource-client';

export function FinanceReceiptFiles({
  disabled,
  label = 'رسید پرداخت (اختیاری)',
}: {
  disabled: boolean;
  label?: string;
}) {
  const id = useId();
  return (
    <FormField id={id} label={label}>
      {(control) => (
        <Input
          {...control}
          name="receipt"
          type="file"
          multiple
          disabled={disabled}
          accept="application/pdf,image/png,image/jpeg,image/webp"
        />
      )}
    </FormField>
  );
}

export function receiptFiles(data: FormData) {
  const files = data
    .getAll('receipt')
    .filter((item): item is File => item instanceof File && item.size > 0);
  if (files.length > 5 || files.some((item) => item.size > 5 * 1024 * 1024)) {
    throw new Error('حداکثر پنج فایل در هر بار و پنج مگابایت برای هر فایل مجاز است.');
  }
  return files;
}

export async function uploadFinanceReceipts(ownerPath: string, files: readonly File[]) {
  if (!files.length) return;
  const upload = new FormData();
  for (const file of files) upload.append('files', file);
  await requestFinanceResource(`${ownerPath}/documents`, { method: 'POST', body: upload });
}
