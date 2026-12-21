'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  FinanceAccountPicker,
  requestFinanceAccount,
  type AccountOption,
} from '@/components/finance-accounts/finance-account-picker';
import { Alert } from '@/components/ui/alert';
import { Button, ButtonLink } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { DualCalendarPicker } from '@/components/ui/dual-calendar-picker';
import { Input, Textarea } from '@/components/ui/form-control';
import { FormField } from '@/components/ui/form-field';
import { MoneyInput } from '@/components/ui/money-input';
import { Select } from '@/components/ui/select';
import {
  emptySocialLine,
  requestSocialIntake,
  socialChannels,
  SocialIntakeError,
  type SalesChannel,
  type SocialOrderInput,
  type SocialOrderLine,
  type SocialOrderOptions,
} from '@/lib/orders/social-order-intake';
import {
  exactPaymentAmount,
  paymentTehranTimestamp,
} from '@/lib/payments/payment-accounting-client';
import { formatAdminToman, toAsciiDigits } from '@/lib/presentation/formatters';
import { SocialOrderLineFields } from './social-order-line-fields';

const maxToman = 2_147_483_647;
const maxFileSize = 10 * 1024 * 1024;

type IntakeResult = {
  id: string;
  orderNumber: string;
  status: string;
  grandTotalToman: number;
  receivedToman: number;
  balanceToman: number;
  receiptStatus: string | null;
};

function whole(value: string) {
  const digits = exactPaymentAmount(value);
  return digits === null || Number(digits) > maxToman ? 0 : Number(digits);
}

function lineInput(line: SocialOrderLine): SocialOrderInput['items'][number] {
  const quantity = whole(line.quantity);
  const unitSalePriceToman = whole(line.unitPrice);
  if (!quantity || quantity > 99 || !unitSalePriceToman) {
    throw new Error('تعداد و مبلغ نهایی هر قلم را بررسی کنید.');
  }
  const terms = {
    quantity,
    unitSalePriceToman,
    supplierId: line.supplierId || undefined,
    platingType: line.platingType || undefined,
  };
  if (line.source === 'CATALOG') {
    if (!line.catalog) throw new Error('تنوع محصول را از کاتالوگ انتخاب کنید.');
    return { ...terms, source: 'CATALOG', variantId: line.catalog.id };
  }
  const unitWeightGrams = toAsciiDigits(line.weight.trim()).replace(/[٫،,]/g, '.');
  if (
    !line.name.trim() ||
    !line.supplierId ||
    !/^(?:0|[1-9]\d{0,6})(?:\.\d{1,3})?$/.test(unitWeightGrams) ||
    Number(unitWeightGrams) <= 0
  ) {
    throw new Error('نام، وزن مثبت و تأمین‌کننده برای قلم دستی الزامی‌اند.');
  }
  return {
    ...terms,
    source: 'MANUAL',
    name: line.name.trim(),
    unitWeightGrams,
    sizeLabel: line.size.trim() || undefined,
    imageMediaId: line.imageMediaId,
  };
}

function readText(form: FormData, key: string) {
  return String(form.get(key) ?? '').trim();
}

function normalizedPhone(value: string) {
  return toAsciiDigits(value).replace(/[\s()-]/g, '');
}

export function SocialOrderForm({
  canConfirm,
  canSelectAccount,
  canCreateAccount,
  canCreateSupplier,
}: Readonly<{
  canConfirm: boolean;
  canSelectAccount: boolean;
  canCreateAccount: boolean;
  canCreateSupplier: boolean;
}>) {
  const [lines, setLines] = useState([emptySocialLine('first-item')]);
  const [options, setOptions] = useState<SocialOrderOptions | null>(null);
  const [optionsError, setOptionsError] = useState('');
  const [accountError, setAccountError] = useState('');
  const [accounts, setAccounts] = useState<AccountOption[] | null>(null);
  const [accountId, setAccountId] = useState('');
  const [channel, setChannel] = useState<SalesChannel>('INSTAGRAM');
  const [priority, setPriority] = useState<'NORMAL' | 'URGENT'>('NORMAL');
  const [carrier, setCarrier] = useState('');
  const [phone, setPhone] = useState('');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [lookup, setLookup] = useState('');
  const [lookingUp, setLookingUp] = useState(false);
  const [receiptFile, setReceiptFile] = useState<File | null>(null);
  const [receiptAmount, setReceiptAmount] = useState('');
  const [confirm, setConfirm] = useState(false);
  const [receivedAt, setReceivedAt] = useState('');
  const [uploading, setUploading] = useState(0);
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<IntakeResult | null>(null);
  const [retry, setRetry] = useState(false);
  const [duplicate, setDuplicate] = useState('');
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const requestId = useRef<string>(null);
  const receiptId = useRef<string>(null);
  const frozenRequest = useRef<FormData>(null);
  const submitting = useRef(false);

  useEffect(() => {
    const abort = new AbortController();
    requestSocialIntake<SocialOrderOptions>('options', { signal: abort.signal })
      .then(setOptions)
      .catch((issue) => {
        if (!abort.signal.aborted) setOptionsError(issue.message);
      });
    if (canSelectAccount)
      requestFinanceAccount<AccountOption[]>('/options', { signal: abort.signal })
        .then((items) => {
          setAccounts(items);
          setAccountId(
            (current) =>
              current ||
              items.find(({ defaults }) => defaults.includes('SOCIAL_RECEIPT'))?.id ||
              '',
          );
        })
        .catch((issue) => {
          if (!abort.signal.aborted) setAccountError(issue.message);
        });
    return () => abort.abort();
  }, [canSelectAccount, revision]);

  const total = lines.reduce(
    (amount, line) => amount + whole(line.unitPrice) * whole(line.quantity),
    0,
  );
  const requestedReceipt = whole(receiptAmount);

  async function findCustomer() {
    const number = normalizedPhone(phone);
    if (!number) {
      setLookup('شمارهٔ همراه را وارد کنید.');
      return;
    }
    setLookingUp(true);
    setLookup('');
    try {
      const match = await requestSocialIntake<componentsCustomerLookup>('customer-lookup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: number }),
      });
      setPhone(match.phone);
      if (match.customer) {
        setFirstName(match.customer.firstName || '');
        setLastName(match.customer.lastName || '');
        setLookup('پروندهٔ مشتری پیدا شد.');
      } else {
        setLookup('برای این شماره با ثبت سفارش پروندهٔ مشتری ساخته می‌شود.');
      }
    } catch (issue) {
      setLookup(issue instanceof Error ? issue.message : 'جست‌وجوی مشتری انجام نشد.');
    } finally {
      setLookingUp(false);
    }
  }

  async function uploadImage(file: File) {
    if (file.size > maxFileSize) throw new Error('اندازهٔ تصویر نباید از ۱۰ مگابایت بیشتر باشد.');
    setUploading((current) => current + 1);
    try {
      const body = new FormData();
      body.set('file', file);
      return (await requestSocialIntake<{ id: string }>('images', { method: 'POST', body })).id;
    } finally {
      setUploading((current) => current - 1);
    }
  }

  function buildRequest(form: FormData) {
    const items = lines.map(lineInput);
    if (!total || total > maxToman)
      throw new Error('جمع سفارش خارج از محدودهٔ تومان قابل ثبت است.');
    if (!carrier) throw new Error('روش ارسال را انتخاب کنید.');
    const number = normalizedPhone(phone);
    const postalCode = toAsciiDigits(readText(form, 'postalCode')).replace(/\s/g, '');
    if (!/^\d{10}$/.test(postalCode)) throw new Error('کد پستی باید ده رقم باشد.');
    const order: SocialOrderInput = {
      requestId: (requestId.current ??= globalThis.crypto.randomUUID()),
      channel,
      customer: { firstName: firstName.trim(), lastName: lastName.trim(), phone: number },
      shippingAddress: {
        recipientName: readText(form, 'recipientName') || `${firstName.trim()} ${lastName.trim()}`,
        phone: normalizedPhone(readText(form, 'recipientPhone')) || number,
        province: readText(form, 'province'),
        city: readText(form, 'city'),
        addressLine: readText(form, 'address'),
        postalCode,
      },
      shippingCarrierId: carrier,
      shippingPriority: priority,
      socialContact: readText(form, 'socialContact') || undefined,
      customerNote: readText(form, 'notes') || undefined,
      customerSmsEnabled: form.get('sendSms') === 'on',
      items,
    };
    const duplicateReason = readText(form, 'duplicateReason');
    if (duplicate && duplicateReason.length < 3)
      throw new Error('دلیل ادامه پس از هشدار را وارد کنید.');
    let receipt;
    if (receiptAmount.trim() || receiptFile || confirm) {
      if (!requestedReceipt || requestedReceipt > total || !receiptFile || !accountId) {
        throw new Error('برای ثبت رسید، مبلغ معتبر، حساب مقصد و تصویر رسید لازم است.');
      }
      if (receiptFile.size > maxFileSize)
        throw new Error('اندازهٔ رسید نباید از ۱۰ مگابایت بیشتر باشد.');
      const bankReference = confirm ? readText(form, 'bankReference') : undefined;
      const timestamp = confirm ? paymentTehranTimestamp(receivedAt) : undefined;
      if (confirm && (!bankReference || bankReference.length < 4 || !timestamp)) {
        throw new Error('برای تأیید هم‌زمان، مرجع بانک و زمان وصول را وارد کنید.');
      }
      receipt = {
        requestId: (receiptId.current ??= globalThis.crypto.randomUUID()),
        amountToman: requestedReceipt,
        accountId,
        bankReference,
        receivedAt: timestamp,
      };
    }
    const body = new FormData();
    body.set(
      'input',
      JSON.stringify({ order, receipt, duplicateReason: duplicateReason || undefined }),
    );
    if (receipt && receiptFile) body.set('receipt', receiptFile);
    return body;
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current || uploading) return;
    setError('');
    submitting.current = true;
    setPending(true);
    try {
      frozenRequest.current ??= buildRequest(new FormData(event.currentTarget));
      setResult(
        await requestSocialIntake<IntakeResult>('intake', {
          method: 'POST',
          body: frozenRequest.current,
        }),
      );
      setRetry(false);
    } catch (issue) {
      const uncertain =
        frozenRequest.current !== null &&
        (!(issue instanceof SocialIntakeError) || issue.status >= 500 || issue.status === 408);
      setRetry(uncertain);
      if (!uncertain) frozenRequest.current = null;
      const message = issue instanceof Error ? issue.message : 'ثبت سفارش انجام نشد.';
      if (
        issue instanceof SocialIntakeError &&
        issue.status === 409 &&
        message.startsWith('سفارش مشابه')
      )
        setDuplicate(message);
      else
        setError(uncertain ? 'نتیجهٔ ثبت مشخص نیست. همان درخواست را دوباره پیگیری کنید.' : message);
    } finally {
      submitting.current = false;
      setPending(false);
    }
  }

  if (result)
    return (
      <Card title="سفارش ثبت شد" className="mt-6">
        <div role="status" className="space-y-2">
          <p>شمارهٔ سفارش {result.orderNumber}</p>
          <p>دریافتی تأییدشده {formatAdminToman(result.receivedToman)}</p>
          <p>مانده {formatAdminToman(result.balanceToman)}</p>
          {result.receiptStatus === 'AWAITING_REVIEW' && <p>رسید در انتظار بررسی است.</p>}
          <ButtonLink href={`/orders?orderId=${encodeURIComponent(result.id)}`}>
            مشاهدهٔ سفارش
          </ButtonLink>
        </div>
      </Card>
    );

  return (
    <form className="mt-6 space-y-4" onSubmit={(event) => void submit(event)} noValidate={retry}>
      <fieldset disabled={pending || retry} className="space-y-4">
        <Card title="محصولات">
          <div className="space-y-3">
            {lines.map((line, index) => (
              <SocialOrderLineFields
                key={line.id}
                line={line}
                index={index}
                suppliers={options?.suppliers ?? []}
                canCreateSupplier={canCreateSupplier}
                canRemove={lines.length > 1}
                onChange={(patch) =>
                  setLines((current) =>
                    current.map((item) => (item.id === line.id ? { ...item, ...patch } : item)),
                  )
                }
                onRemove={() =>
                  setLines((current) => current.filter((item) => item.id !== line.id))
                }
                onUploadImage={uploadImage}
                onSupplierCreated={(supplier) =>
                  setOptions(
                    (current) =>
                      current && {
                        ...current,
                        suppliers: [
                          ...current.suppliers.filter(({ id }) => id !== supplier.id),
                          supplier,
                        ],
                      },
                  )
                }
              />
            ))}
            <Button
              variant="outline"
              disabled={lines.length >= 100}
              onClick={() =>
                setLines((current) => [...current, emptySocialLine(globalThis.crypto.randomUUID())])
              }
            >
              افزودن قلم
            </Button>
          </div>
        </Card>
        <Card title="مشتری">
          <div className="grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <FormField id="social-channel" label="کانال سفارش" required>
              {(control) => (
                <Select
                  {...control}
                  options={socialChannels}
                  value={channel}
                  onValueChange={(value) => setChannel(value as SalesChannel)}
                  required
                />
              )}
            </FormField>
            <FormField id="social-contact" label="نام کاربری یا پیوند پروفایل">
              {(control) => <Input {...control} name="socialContact" maxLength={160} />}
            </FormField>
            <div className="flex items-end gap-2">
              <FormField id="social-phone" label="شمارهٔ همراه مشتری" required>
                {(control) => (
                  <Input
                    {...control}
                    value={phone}
                    type="tel"
                    dir="ltr"
                    required
                    onChange={(event) => {
                      setPhone(event.target.value);
                      setLookup('');
                    }}
                  />
                )}
              </FormField>
              <Button variant="outline" loading={lookingUp} onClick={() => void findCustomer()}>
                جست‌وجو
              </Button>
            </div>
            {lookup && (
              <p role="status" className="text-sm sm:col-span-2 lg:col-span-3">
                {lookup}
              </p>
            )}
            <FormField id="social-first-name" label="نام" required>
              {(control) => (
                <Input
                  {...control}
                  value={firstName}
                  required
                  maxLength={100}
                  onChange={(event) => setFirstName(event.target.value)}
                />
              )}
            </FormField>
            <FormField id="social-last-name" label="نام خانوادگی" required>
              {(control) => (
                <Input
                  {...control}
                  value={lastName}
                  required
                  maxLength={100}
                  onChange={(event) => setLastName(event.target.value)}
                />
              )}
            </FormField>
            <FormField id="social-notes" label="توضیحات سفارش">
              {(control) => <Textarea {...control} name="notes" maxLength={1000} rows={2} />}
            </FormField>
            <Checkbox
              id="social-sms"
              name="sendSms"
              label="ارسال پیامک تراکنشی سفارش"
              defaultChecked
            />
          </div>
        </Card>
        <Card title="ارسال">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <FormField id="social-carrier" label="روش ارسال پس‌کرایه" required>
              {(control) => (
                <Select
                  {...control}
                  value={carrier}
                  onValueChange={setCarrier}
                  options={(options?.carriers ?? []).map(({ id, name }) => ({
                    value: id,
                    label: name,
                  }))}
                  disabled={!options}
                  required
                />
              )}
            </FormField>
            <FormField id="social-priority" label="اولویت ارسال">
              {(control) => (
                <Select
                  {...control}
                  value={priority}
                  onValueChange={(value) => setPriority(value === 'URGENT' ? 'URGENT' : 'NORMAL')}
                  options={[
                    { value: 'NORMAL', label: 'عادی' },
                    { value: 'URGENT', label: 'فوری' },
                  ]}
                />
              )}
            </FormField>
            {(
              [
                ['recipientName', 'نام گیرنده', false, 150],
                ['recipientPhone', 'شمارهٔ همراه گیرنده', false, 20],
                ['province', 'استان', true, 100],
                ['city', 'شهر', true, 100],
                ['postalCode', 'کد پستی', true, 12],
              ] as const
            ).map(([name, label, required, maxLength]) => (
              <FormField key={name} id={`social-${name}`} label={label} required={required}>
                {(control) => (
                  <Input
                    {...control}
                    name={name}
                    required={required}
                    maxLength={maxLength}
                    inputMode={
                      name === 'postalCode' || name === 'recipientPhone' ? 'numeric' : undefined
                    }
                  />
                )}
              </FormField>
            ))}
            <FormField id="social-address" label="نشانی" required>
              {(control) => (
                <Textarea
                  {...control}
                  name="address"
                  required
                  minLength={5}
                  maxLength={1000}
                  rows={2}
                />
              )}
            </FormField>
          </div>
        </Card>
        <Card title="پرداخت کارت‌به‌کارت">
          <div className="space-y-4">
            <p className="font-bold">جمع سفارش {formatAdminToman(total)}</p>
            {canSelectAccount ? (
              <>
                {accountError && <Alert tone="danger">{accountError}</Alert>}
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  <FormField
                    id="social-receipt-amount"
                    label="مبلغ دریافتی (تومان)"
                    hint="برای ثبت بدون دریافت، خالی بگذارید."
                  >
                    {(control) => (
                      <MoneyInput
                        {...control}
                        value={receiptAmount}
                        onChange={(event) => setReceiptAmount(event.target.value)}
                      />
                    )}
                  </FormField>
                  {accounts ? (
                    <FinanceAccountPicker
                      accounts={accounts}
                      purpose="SOCIAL_RECEIPT"
                      value={accountId}
                      onChange={setAccountId}
                      onAccountAdded={
                        canCreateAccount
                          ? (account) =>
                              setAccounts((current) => [
                                ...(current ?? []),
                                {
                                  id: account.id,
                                  label: account.label,
                                  kind: account.kind,
                                  defaults: [],
                                },
                              ])
                          : undefined
                      }
                    />
                  ) : (
                    <p role="status" className="text-sm">
                      فهرست حساب‌های بانکی هنوز دریافت نشده است.
                    </p>
                  )}
                  <FormField
                    id="social-receipt-file"
                    label="تصویر رسید بانکی"
                    hint="JPEG، PNG یا WebP تا ۱۰ مگابایت"
                  >
                    {(control) => (
                      <Input
                        {...control}
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        onChange={(event) => setReceiptFile(event.target.files?.[0] ?? null)}
                      />
                    )}
                  </FormField>
                </div>
                {requestedReceipt > 0 && requestedReceipt <= total && (
                  <p>مانده پس از تأیید {formatAdminToman(total - requestedReceipt)}</p>
                )}
                {canConfirm && (
                  <Checkbox
                    id="social-confirm"
                    label="تأیید پرداخت هم‌زمان با ثبت سفارش"
                    checked={confirm}
                    onChange={(event) => setConfirm(event.target.checked)}
                  />
                )}
                {confirm && (
                  <div className="grid gap-3 sm:grid-cols-2">
                    <FormField
                      id="social-bank-reference"
                      label="مرجع تأییدشدهٔ گردش بانکی"
                      required
                    >
                      {(control) => (
                        <Input
                          {...control}
                          name="bankReference"
                          required
                          minLength={4}
                          maxLength={120}
                        />
                      )}
                    </FormField>
                    <DualCalendarPicker
                      label="تاریخ و زمان وصول"
                      value={receivedAt}
                      onChange={setReceivedAt}
                      required
                    />
                  </div>
                )}
              </>
            ) : (
              <p className="text-sm">ثبت دریافت به دسترسی انتخاب حساب مالی نیاز دارد.</p>
            )}
          </div>
        </Card>
        {duplicate && (
          <Alert tone="warning">
            <div className="space-y-2">
              <p>{duplicate}</p>
              <Button size="sm" variant="outline" onClick={() => setDuplicate('')}>
                بازبینی اطلاعات سفارش
              </Button>
            </div>
          </Alert>
        )}
        {duplicate && canConfirm && (
          <FormField id="social-duplicate-reason" label="دلیل ادامهٔ ثبت سفارش مشابه" required>
            {(control) => (
              <Textarea
                {...control}
                name="duplicateReason"
                required
                minLength={3}
                maxLength={300}
              />
            )}
          </FormField>
        )}
      </fieldset>
      {optionsError && (
        <Alert tone="danger">
          {optionsError}{' '}
          <Button
            size="sm"
            onClick={() => {
              setOptionsError('');
              setRevision((value) => value + 1);
            }}
          >
            دریافت دوباره
          </Button>
        </Alert>
      )}
      {error && <Alert tone="danger">{error}</Alert>}
      <Button
        type="submit"
        disabled={!options || uploading > 0 || (Boolean(duplicate) && !canConfirm)}
        loading={pending}
      >
        {retry ? 'پیگیری همان ثبت' : 'ثبت سفارش'}
      </Button>
    </form>
  );
}

type componentsCustomerLookup = {
  phone: string;
  customer: { firstName: string | null; lastName: string | null } | null;
};
