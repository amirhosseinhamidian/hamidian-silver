'use client';

import { useRef, useState, type FormEvent } from 'react';
import { AttachmentGallery } from '@/components/finance/attachment-gallery';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/ui/cn';
import {
  transferEndpoint,
  transferError,
  type TransferDetail,
  type TransferDocument,
} from '@/lib/supplier-transfers/client';
import { formatAdminDateTime, formatAdminInteger } from '@/lib/presentation/formatters';
import { persianDay } from '@/lib/supplier-transfers/report';
import {
  transferDocumentCategories,
  TransferAttachmentFields,
  useTransferAttachmentDraft,
} from './supplier-transfer-attachments';
import { natureLabels } from './supplier-transfer-form';
import { toman } from './supplier-transfer-report';
import { useTransferResource } from './use-transfer-resource';

export function SupplierTransferDetails({
  id,
  readDocuments,
  writeDocuments,
  canCorrect,
  canReturn,
  onCorrect,
  onReturn,
  revision,
}: {
  id: string;
  readDocuments: boolean;
  writeDocuments: boolean;
  canCorrect: boolean;
  canReturn: boolean;
  onCorrect: (transfer: TransferDetail) => void;
  onReturn: (transfer: TransferDetail) => void;
  revision: number;
}) {
  const state = useTransferResource<TransferDetail>(`/${id}`, revision);
  if (state.error) return <p role="alert">{state.error}</p>;
  const row = state.value;
  if (!row) return <p role="status">در حال دریافت جزئیات…</p>;
  const remaining =
    BigInt(row.amountToman) -
    row.returns.reduce((sum, item) => sum + BigInt(item.amountToman), BigInt(0));
  const fields = [
    ['تأمین‌کننده', row.supplierName],
    ['تاریخ واریز', persianDay(row.paidDay)],
    ['مبلغ واریز', toman(row.amountToman)],
    ['حساب پرداخت‌کننده', row.accountLabel ?? 'تعیین نشده'],
    ['ماهیت واریز', natureLabels[row.nature]],
    ['مبلغ خرید', row.purchaseToman ? toman(row.purchaseToman) : 'ثبت نشده'],
    ['تاریخ خرید', row.purchaseDay ? persianDay(row.purchaseDay) : 'ثبت نشده'],
    ['وضعیت دفتر', row.posted ? 'ثبت شده' : 'سند دفتر ندارد'],
    ['توضیح', row.note ?? 'ثبت نشده'],
  ] as const;
  return (
    <div className="space-y-5 text-sm">
      <dl className="grid gap-x-6 gap-y-4 rounded-lg border border-[var(--admin-color-border)] bg-[var(--admin-color-surface-subtle)] px-3 py-3 sm:grid-cols-2">
        {fields.map(([title, value]) => (
          <div key={title} className="min-w-0">
            <dt className="text-[var(--admin-color-muted)]">{title}</dt>
            <dd
              className={cn(
                'mt-1 break-words font-semibold',
                title === 'مبلغ واریز' && 'text-base font-bold tabular-nums',
              )}
            >
              {value}
            </dd>
          </div>
        ))}
      </dl>
      <div className="flex flex-wrap gap-2">
        {canCorrect && (
          <Button variant="outline" onClick={() => onCorrect(row)}>
            اصلاح واریزی
          </Button>
        )}
        {canReturn && remaining > BigInt(0) && (
          <Button variant="outline" onClick={() => onReturn(row)}>
            ثبت برگشت وجه
          </Button>
        )}
      </div>
      <section className="space-y-2">
        <h3 className="font-bold">وجه برگشتی</h3>
        <p>مبلغ قابل برگشت {toman(remaining)}</p>
        {row.returns.length > 0 && (
          <ul className="space-y-2">
            {row.returns.map((item) => (
              <li
                key={item.id}
                className="break-words border-b border-[var(--admin-color-border)] pb-2"
              >
                <strong>
                  {persianDay(item.returnedDay)} · {toman(item.amountToman)}
                </strong>
                <p>{item.reason}</p>
                <p>
                  {item.accountLabel ?? 'حساب تعیین نشده'} ·{' '}
                  {item.posted ? 'ثبت دفتر' : 'سند دفتر ندارد'}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>
      {(readDocuments || writeDocuments) && (
        <TransferDocuments key={id} id={id} read={readDocuments} write={writeDocuments} />
      )}
      <section className="space-y-2">
        <h3 className="font-bold">سابقه تغییرات</h3>
        {row.revisions.map(({ version, reason, createdAt, actorId, values }) => (
          <details
            key={version}
            className="rounded-lg border border-[var(--admin-color-border)] p-3"
          >
            <summary className="cursor-pointer">
              نسخه {formatAdminInteger(version)} · {formatAdminDateTime(createdAt)} ·{' '}
              {reason ?? 'ثبت اولیه'}
            </summary>
            <p className="mt-2">
              واریزی {toman(values.amountToman)} در {persianDay(values.paidDay)} ·{' '}
              {natureLabels[values.nature]}
            </p>
            <p>
              خرید {values.purchaseToman ? toman(values.purchaseToman) : 'بدون مبلغ'} ·{' '}
              {values.purchaseDay ? persianDay(values.purchaseDay) : 'بدون تاریخ'}
            </p>
            {values.note && <p className="break-words">{values.note}</p>}
            <p className="break-all">
              ثبت‌کننده <bdi>{actorId}</bdi>
            </p>
            {values.accountId && (
              <p className="break-all">
                شناسهٔ حساب <bdi>{values.accountId}</bdi>
              </p>
            )}
            <p className="break-all">
              شناسهٔ تأمین‌کننده <bdi>{values.supplierId}</bdi>
            </p>
          </details>
        ))}
      </section>
    </div>
  );
}

function TransferDocuments({ id, read, write }: { id: string; read: boolean; write: boolean }) {
  const [revision, setRevision] = useState(0);
  const documents = useTransferResource<TransferDocument[]>(
    read ? `/${id}/documents` : null,
    revision,
  );
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const inFlight = useRef(false);
  const draft = useTransferAttachmentDraft();
  const attachments = documents.value ?? [];

  async function attach(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current || !write) return;
    setSaved(false);
    setError('');
    if (!transferDocumentCategories.some(([key]) => draft.files[key].length)) {
      setError('دست‌کم یک فایل انتخاب کنید.');
      return;
    }
    inFlight.current = true;
    setPending(true);
    try {
      await draft.upload(id);
      setSaved(true);
    } catch (issue) {
      setError(transferError(issue));
    } finally {
      inFlight.current = false;
      setPending(false);
      setRevision((value) => value + 1);
    }
  }

  return (
    <section className="space-y-2">
      <h3 className="font-bold">مستندات</h3>
      {documents.loading && <p role="status">در حال دریافت مستندات…</p>}
      {documents.error && <p role="alert">{documents.error}</p>}
      {read && (
        <AttachmentGallery
          scopeKey={id}
          groups={transferDocumentCategories.map(([key, name]) => ({
            id: key,
            title: key === 'RECEIPT' ? 'رسیدهای واریز ثبت‌شده' : 'فاکتورهای خرید ثبت‌شده',
            items: attachments
              .filter((file) => file.category === key)
              .map((file, index) => ({
                id: file.id,
                title: `${name} ${formatAdminInteger(index + 1)}`,
                source: 'saved' as const,
                mimeType: file.mimeType,
                downloadPath: `${transferEndpoint}/${id}/documents/${file.id}`,
              })),
          }))}
        />
      )}
      {documents.value?.length === 0 && <p>مستندی پیوست نشده است.</p>}
      {write && (
        <form onSubmit={attach} className="space-y-3" aria-busy={pending}>
          <TransferAttachmentFields draft={draft} pending={pending} />
          {saved && <p role="status">مستندات اضافه شدند.</p>}
          {error && <p role="alert">{error}</p>}
          <Button variant="outline" type="submit" disabled={pending}>
            {pending ? 'در حال بارگذاری…' : 'افزودن مستندات'}
          </Button>
        </form>
      )}
    </section>
  );
}
