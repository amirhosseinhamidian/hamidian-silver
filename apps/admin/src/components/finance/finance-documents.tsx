'use client';

import type { components } from '@hamidian/contracts';
import { useRef, useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { requestFinanceResource } from '@/lib/finance/resource-client';
import { formatAdminInteger } from '@/lib/presentation/formatters';
import { AttachmentFilePicker } from './attachment-file-picker';
import { AttachmentGallery } from './attachment-gallery';
import { financeDocumentSelection, type AttachmentGroup } from './attachment-types';
import { useFinanceResource } from './use-finance-resource';

type Document = components['schemas']['FinanceDocumentDto'] & { category?: 'RECEIPT' | 'INVOICE' };

export async function uploadFinanceReceipts(path: string, files: readonly File[]) {
  if (!files.length) return;
  const body = new FormData();
  for (const file of files) body.append('files', file);
  await requestFinanceResource(path, { method: 'POST', body });
}

export function FinanceDocuments({
  path,
  read = true,
  write = false,
  title,
  label = 'مستند',
}: {
  path: string;
  read?: boolean;
  write?: boolean;
  title?: string;
  label?: string;
}) {
  return <FinanceDocumentSection key={path} {...{ path, read, write, title, label }} />;
}

function FinanceDocumentSection({
  path,
  read,
  write,
  title,
  label,
}: {
  path: string;
  read: boolean;
  write: boolean;
  title?: string;
  label: string;
}) {
  const [revision, setRevision] = useState(0);
  const [files, setFiles] = useState<File[]>([]);
  const [pending, setPending] = useState(false);
  const [feedback, setFeedback] = useState<{ failed: boolean; message: string }>();
  const busy = useRef(false);
  const documents = useFinanceResource<Document[]>(read ? path : null, revision);
  const groups = [
    { id: 'RECEIPT', title: 'رسیدهای ثبت‌شده', label: 'رسید' },
    { id: 'INVOICE', title: 'فاکتورهای ثبت‌شده', label: 'فاکتور' },
    { id: 'general', title: undefined, label },
  ].map(({ id, title, label }): AttachmentGroup => ({
    id,
    title,
    items: (documents.value ?? [])
      .filter((document) => (document.category ?? 'general') === id)
      .map((document, index) => ({
        id: document.id,
        title: `${label} ${formatAdminInteger(index + 1)}`,
        source: 'saved',
        mimeType: document.mimeType,
        downloadPath: `${path}/${document.id}`,
      })),
  }));

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy.current || !write) return;
    if (!files.length) {
      setFeedback({ failed: true, message: 'دست‌کم یک فایل انتخاب کنید.' });
      return;
    }
    busy.current = true;
    setPending(true);
    setFeedback(undefined);
    try {
      await uploadFinanceReceipts(path, files);
      setFiles([]);
      setFeedback({ failed: false, message: 'مستندات اضافه شدند.' });
    } catch (issue) {
      setFeedback({
        failed: true,
        message: issue instanceof Error ? issue.message : 'ثبت مستند انجام نشد.',
      });
    } finally {
      busy.current = false;
      setPending(false);
      setRevision((value) => value + 1);
    }
  }

  return (
    <section className="space-y-2" aria-label={title}>
      {title && <h3 className="font-bold">{title}</h3>}
      {documents.loading && <p role="status">در حال دریافت مستندات…</p>}
      {documents.error && <p role="alert">{documents.error}</p>}
      {documents.value?.length === 0 && <p>مستندی ثبت نشده است.</p>}
      <AttachmentGallery scopeKey={path} groups={groups} />
      {write && (
        <form onSubmit={submit} className="space-y-2" aria-busy={pending}>
          <AttachmentFilePicker
            label={`انتخاب ${label}`}
            {...financeDocumentSelection}
            files={files}
            onFilesChange={setFiles}
            loading={pending}
          />
          <Button type="submit" variant="outline" disabled={pending}>
            {pending ? 'در حال بارگذاری…' : 'افزودن مستندات'}
          </Button>
          {feedback && <p role={feedback.failed ? 'alert' : 'status'}>{feedback.message}</p>}
        </form>
      )}
    </section>
  );
}
