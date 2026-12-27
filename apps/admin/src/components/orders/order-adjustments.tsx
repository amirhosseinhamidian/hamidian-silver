'use client';

import { useRouter } from 'next/navigation';
import { useId, useRef, useState, type FormEvent } from 'react';
import { AttachmentFilePicker } from '@/components/finance/attachment-file-picker';
import { receiptImageFormats } from '@/components/finance/attachment-types';
import {
  FinanceAccountPicker,
  requestFinanceAccount,
  type AccountOption,
} from '@/components/finance-accounts/finance-account-picker';
import { Alert } from '@/components/ui/alert';
import { BottomSheet, BottomSheetContent, BottomSheetTrigger } from '@/components/ui/bottom-sheet';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Textarea } from '@/components/ui/form-control';
import { FormField } from '@/components/ui/form-field';
import { MoneyInput } from '@/components/ui/money-input';
import { Select } from '@/components/ui/select';
import type { AdminOrder } from '@/lib/orders/orders-model';
import {
  emptySocialLine,
  requestSocialIntake,
  socialOrderLineInput,
  socialOrderWholeToman,
  type SocialOrderOptions,
} from '@/lib/orders/social-order-intake';
import { formatAdminToman } from '@/lib/presentation/formatters';
import { ADMIN_MEDIA_UPLOAD_LIMIT_BYTES } from '@/lib/security/media-upload';
import { SocialOrderLineFields } from './social-order-line-fields';

class OrderChangeError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

async function postOrderChange(path: string, body: string | FormData) {
  const response = await fetch(path, {
    method: 'POST',
    body,
    ...(typeof body === 'string' ? { headers: { 'Content-Type': 'application/json' } } : {}),
  });
  if (!response.ok) {
    const result = await response.json().catch(() => null);
    const message = result?.error?.message ?? result?.message;
    throw new OrderChangeError(
      response.status,
      typeof message === 'string' && /[آ-ی]/.test(message) ? message : 'ثبت تغییر سفارش انجام نشد.',
    );
  }
}

export function SupplementalReceipt({ order }: { order: AdminOrder }) {
  const router = useRouter();
  const id = useId();
  const [open, setOpen] = useState(false);
  const [accounts, setAccounts] = useState<AccountOption[]>();
  const [accountId, setAccountId] = useState('');
  const [amount, setAmount] = useState('');
  const [pending, setPending] = useState(false);
  const [retry, setRetry] = useState(false);
  const [files, setFiles] = useState<File[]>([]);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const request = useRef<FormData>(null);
  const posting = useRef(false);
  const balance = order.payment?.balanceToman ?? order.grandTotalToman;

  const excess = balance === 0;

  async function load() {
    setError('');
    setAmount(String(balance));
    try {
      const options = await requestFinanceAccount<AccountOption[]>('/options');
      setAccountId(options.find(({ defaults }) => defaults.includes('SOCIAL_RECEIPT'))?.id ?? '');
      setAccounts(options);
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : 'فهرست حساب‌ها در دسترس نیست.');
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    event.stopPropagation();
    if (posting.current) return;
    if (!request.current) {
      const received = socialOrderWholeToman(amount);
      const [file] = files;
      if (!received || !accountId || !file) {
        setError('مبلغ، حساب مقصد و تصویر رسید تا ۱۰ مگابایت لازم است.');
        return;
      }
      const body = new FormData();
      body.set('file', file);
      body.set('amountToman', String(received));
      body.set('accountId', accountId);
      body.set('idempotencyKey', globalThis.crypto.randomUUID());
      request.current = body;
    }
    posting.current = true;
    setPending(true);
    setError('');
    try {
      await postOrderChange(`/api/orders/${order.id}/receipt`, request.current);
      request.current = null;
      setFiles([]);
      setRetry(false);
      setNotice('رسید برای بررسی ثبت شد.');
      setOpen(false);
      router.refresh();
    } catch (issue) {
      const rejected =
        issue instanceof OrderChangeError && [400, 401, 403, 404, 409, 413].includes(issue.status);
      if (rejected) request.current = null;
      setRetry(!rejected);
      setError(issue instanceof Error ? issue.message : 'ثبت رسید انجام نشد.');
    } finally {
      posting.current = false;
      setPending(false);
    }
  }

  return (
    <Card
      title={
        order.manualBalanceRequired
          ? 'مابه‌التفاوت سفارش سایت'
          : excess
            ? 'اضافه‌دریافت'
            : 'دریافت تکمیلی'
      }
    >
      <p className="mb-3 text-sm">ماندهٔ قابل پرداخت {formatAdminToman(balance)}</p>
      {notice && <Alert tone="success">{notice}</Alert>}
      <BottomSheet
        open={open}
        onOpenChange={(next) => {
          if (posting.current) return;
          setOpen(next);
          if (next && !request.current) void load();
          if (!next && !request.current) setFiles([]);
        }}
      >
        <BottomSheetTrigger asChild>
          <Button variant="outline">
            {excess ? 'ثبت رسید اضافه‌دریافت' : 'افزودن رسید دریافت'}
          </Button>
        </BottomSheetTrigger>
        <BottomSheetContent title="رسید دریافت تکمیلی" description="ثبت گردش بانکی برای بررسی مدیر">
          <form onSubmit={(event) => void submit(event)} className="space-y-3">
            {error && <Alert tone="danger">{error}</Alert>}
            {retry && (
              <p role="status" className="text-sm">
                برای بررسی نتیجه، همان درخواست را دوباره ارسال کنید.
              </p>
            )}
            <FormField id={`${id}-amount`} label="مبلغ واقعی دریافتی (تومان)" required>
              {(control) => (
                <MoneyInput
                  {...control}
                  value={amount}
                  disabled={pending || retry}
                  readOnly={order.manualBalanceRequired}
                  onChange={(event) => setAmount(event.target.value)}
                  required
                />
              )}
            </FormField>
            {socialOrderWholeToman(amount) > balance && (
              <p className="text-sm">مازاد پس از تأیید رسید وارد صف استرداد می‌شود.</p>
            )}
            {accounts ? (
              <FinanceAccountPicker
                accounts={accounts}
                purpose="SOCIAL_RECEIPT"
                value={accountId}
                onChange={setAccountId}
                disabled={pending || retry}
              />
            ) : (
              <Button variant="outline" onClick={() => void load()}>
                دریافت فهرست حساب‌ها
              </Button>
            )}
            <AttachmentFilePicker
              label="تصویر رسید"
              formats={receiptImageFormats}
              maxFiles={1}
              maxBytes={ADMIN_MEDIA_UPLOAD_LIMIT_BYTES}
              files={files}
              onFilesChange={setFiles}
              disabled={pending || retry}
              required
            />
            <Button type="submit" loading={pending} disabled={!accounts}>
              ثبت رسید
            </Button>
          </form>
        </BottomSheetContent>
      </BottomSheet>
    </Card>
  );
}

export function OrderItemReplacement({
  order,
  canCreateSupplier,
}: {
  order: AdminOrder;
  canCreateSupplier: boolean;
}) {
  const router = useRouter();
  const id = useId();
  const [open, setOpen] = useState(false);
  const [itemId, setItemId] = useState(order.items[0]?.id ?? '');
  const [options, setOptions] = useState<SocialOrderOptions>();
  const [line, setLine] = useState(() => emptySocialLine(id));
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const [imagePending, setImagePending] = useState(false);
  const requestId = useRef<string>(null);
  const posting = useRef(false);

  async function load() {
    setError('');
    try {
      setOptions(await requestSocialIntake<SocialOrderOptions>('options'));
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : 'فهرست تأمین‌کنندگان دریافت نشد.');
    }
  }

  async function upload(file: File) {
    const data = new FormData();
    data.set('file', file);
    setImagePending(true);
    try {
      return (await requestSocialIntake<{ id: string }>('images', { method: 'POST', body: data }))
        .id;
    } finally {
      setImagePending(false);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    event.stopPropagation();
    if (posting.current || imagePending || !itemId) return;
    const reason = String(new FormData(event.currentTarget).get('reason') ?? '').trim();
    posting.current = true;
    setPending(true);
    setError('');
    try {
      const body = {
        reason,
        item: socialOrderLineInput(line),
        requestId: (requestId.current ??= globalThis.crypto.randomUUID()),
      };
      await postOrderChange(
        `/api/orders/${order.id}/items/${itemId}/replacement`,
        JSON.stringify(body),
      );
      requestId.current = null;
      setLine(emptySocialLine(id));
      setOpen(false);
      router.refresh();
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : 'جایگزینی انجام نشد.');
    } finally {
      posting.current = false;
      setPending(false);
    }
  }

  return (
    <Card title="تغییر قلم سفارش">
      <BottomSheet
        open={open}
        onOpenChange={(next) => {
          if (posting.current) return;
          setOpen(next);
          if (next) void load();
        }}
      >
        <BottomSheetTrigger asChild>
          <Button variant="outline">جایگزینی قلم</Button>
        </BottomSheetTrigger>
        <BottomSheetContent title="جایگزینی قلم" description="قلم جدید و دلیل تغییر را ثبت کنید.">
          <form onSubmit={(event) => void submit(event)} className="space-y-4">
            {error && <Alert tone="danger">{error}</Alert>}
            <FormField id={`${id}-original`} label="قلم قبلی">
              {(control) => (
                <Select
                  {...control}
                  value={itemId}
                  onValueChange={setItemId}
                  options={order.items.map((item) => ({ value: item.id, label: item.productName }))}
                />
              )}
            </FormField>
            <SocialOrderLineFields
              line={line}
              index={0}
              suppliers={options?.suppliers ?? []}
              canCreateSupplier={canCreateSupplier}
              canRemove={false}
              onRemove={() => {}}
              onChange={(patch) => setLine((current) => ({ ...current, ...patch }))}
              onUploadImage={upload}
              onSupplierCreated={(supplier) =>
                setOptions(
                  (current) =>
                    current && {
                      ...current,
                      suppliers: [
                        ...current.suppliers.filter((existing) => existing.id !== supplier.id),
                        supplier,
                      ],
                    },
                )
              }
            />
            <FormField id={`${id}-reason`} label="دلیل جایگزینی" required>
              {(control) => (
                <Textarea {...control} name="reason" required minLength={3} maxLength={500} />
              )}
            </FormField>
            <Button type="submit" loading={pending} disabled={!options || imagePending || !itemId}>
              ثبت جایگزینی
            </Button>
          </form>
        </BottomSheetContent>
      </BottomSheet>
    </Card>
  );
}

export function OrderItemRemoval({ order }: { order: AdminOrder }) {
  const router = useRouter();
  const id = useId();
  const [open, setOpen] = useState(false);
  const [itemId, setItemId] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const requestId = useRef<string>(null);
  const posting = useRef(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (posting.current || !itemId) return;
    const reason = String(new FormData(event.currentTarget).get('reason') ?? '').trim();
    if (reason.length < 3) {
      setError('دلیل حذف را با دست‌کم سه نویسه وارد کنید.');
      return;
    }

    posting.current = true;
    setPending(true);
    setError('');
    try {
      await postOrderChange(
        `/api/orders/${order.id}/items/${itemId}/removal`,
        JSON.stringify({
          requestId: (requestId.current ??= globalThis.crypto.randomUUID()),
          reason,
        }),
      );
      requestId.current = null;
      setItemId('');
      setOpen(false);
      router.refresh();
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : 'حذف قلم انجام نشد.');
    } finally {
      posting.current = false;
      setPending(false);
    }
  }

  return (
    <BottomSheet
      open={open}
      onOpenChange={(next) => {
        if (posting.current) return;
        if (next) setError('');
        setOpen(next);
      }}
    >
      <BottomSheetTrigger asChild>
        <Button variant="outline">حذف قلم از سفارش</Button>
      </BottomSheetTrigger>
      <BottomSheetContent
        title="حذف قلم از سفارش"
        description="قلم و دلیل حذف را ثبت کنید. مازاد وجه تأییدشده برای بازگشت وجه در صف قرار می‌گیرد."
      >
        <form onSubmit={(event) => void submit(event)} className="space-y-4">
          {error && <Alert tone="danger">{error}</Alert>}
          <FormField id={`${id}-item`} label="قلم سفارش" required>
            {(control) => (
              <Select
                {...control}
                value={itemId}
                onValueChange={(next) => {
                  requestId.current = null;
                  setItemId(next);
                }}
                options={order.items.map((item) => ({ value: item.id, label: item.productName }))}
              />
            )}
          </FormField>
          <FormField id={`${id}-reason`} label="دلیل حذف" required>
            {(control) => (
              <Textarea
                {...control}
                name="reason"
                onChange={() => {
                  requestId.current = null;
                }}
                required
                minLength={3}
                maxLength={500}
              />
            )}
          </FormField>
          <Button type="submit" variant="danger" loading={pending} disabled={!itemId}>
            تأیید حذف قلم
          </Button>
        </form>
      </BottomSheetContent>
    </BottomSheet>
  );
}
