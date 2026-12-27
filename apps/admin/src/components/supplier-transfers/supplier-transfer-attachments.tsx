'use client';

import { useState } from 'react';
import { AttachmentFilePicker } from '@/components/finance/attachment-file-picker';
import { financeDocumentSelection } from '@/components/finance/attachment-types';
import {
  attachTransferFiles,
  transferError,
  type TransferDocument,
} from '@/lib/supplier-transfers/client';

type Category = TransferDocument['category'];
type DraftFiles = Record<Category, File[]>;

export const transferDocumentCategories = [
  ['RECEIPT', 'رسید واریز'],
  ['INVOICE', 'فاکتور خرید'],
] as const satisfies ReadonlyArray<readonly [Category, string]>;

export function useTransferAttachmentDraft() {
  const [files, setFiles] = useState<DraftFiles>({ RECEIPT: [], INVOICE: [] });

  function choose(category: Category, selection: File[]) {
    setFiles((current) => ({ ...current, [category]: selection }));
  }

  async function upload(id: string) {
    for (const [category, label] of transferDocumentCategories) {
      if (!files[category].length) continue;
      try {
        await attachTransferFiles(id, category, files[category]);
      } catch (issue) {
        throw new Error(`بارگذاری ${label} کامل نشد. ${transferError(issue)}`);
      }
      choose(category, []);
    }
  }

  return { files, choose, upload };
}

export function TransferAttachmentFields({
  draft,
  pending,
}: {
  draft: ReturnType<typeof useTransferAttachmentDraft>;
  pending: boolean;
}) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {transferDocumentCategories.map(([category, label]) => (
        <AttachmentFilePicker
          key={category}
          label={`${label} (اختیاری)`}
          {...financeDocumentSelection}
          files={draft.files[category]}
          onFilesChange={(files) => draft.choose(category, files)}
          disabled={pending}
        />
      ))}
    </div>
  );
}
