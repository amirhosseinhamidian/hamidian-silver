'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { cityOptionsFor, PROVINCE_OPTIONS } from '@hamidian/locale';
import type { components } from '@hamidian/contracts';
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
  socialOrderLineInput,
  socialOrderWholeToman,
  type SalesChannel,
  type SocialOrderInput,
  type SocialOrderOptions,
} from '@/lib/orders/social-order-intake';
import { paymentTehranTimestamp } from '@/lib/payments/payment-accounting-client';
import {
  formatAdminToman,
  parseAdminWholeToman,
  toAsciiDigits,
} from '@/lib/presentation/formatters';
import { formatCalendarDay, todayInTehran } from '@/lib/presentation/dual-calendar';
import { ADMIN_MEDIA_UPLOAD_LIMIT_BYTES } from '@/lib/security/media-upload';
import { SocialImageField } from './social-image-field';
import { SocialOrderLineFields } from './social-order-line-fields';

const maxToman = 2_147_483_647;

type IntakeResult = components['schemas']['SocialOrderIntakeResultDto'];

function readText(form: FormData, key: string) {
  return String(form.get(key) ?? '').trim();
}

function normalizedPhone(value: string) {
  return toAsciiDigits(value).replace(/[\s()-]/g, '');
}

const iranianMobile = /^(?:0098|\+98|98|0)?9\d{9}$/;
const tehranTime = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Tehran',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

function currentTehranOrderTime() {
  const now = new Date();
  return `${formatCalendarDay(todayInTehran(now), 'persian')} ${tehranTime.format(now)}`;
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
  const [province, setProvince] = useState('');
  const [city, setCity] = useState('');
  const [phone, setPhone] = useState('');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [lookup, setLookup] = useState('');
  const [lookingUp, setLookingUp] = useState(false);
  const [receiptFile, setReceiptFile] = useState<File | null>(null);
  const [receiptAmount, setReceiptAmount] = useState('');
  const [discount, setDiscount] = useState('');
  const [orderTime] = useState(currentTehranOrderTime);
  const [uploading, setUploading] = useState(0);
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<IntakeResult | null>(null);
  const [retry, setRetry] = useState(false);
  const [duplicate, setDuplicate] = useState('');
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [revision, setRevision] = useState(0);
  const formRef = useRef<HTMLFormElement>(null);
  const requestId = useRef<string>(null);
  const receiptId = useRef<string>(null);
  const frozenRequest = useRef<FormData>(null);
  const submitting = useRef(false);

  useEffect(() => {
    if (!pending && Object.keys(fieldErrors).length) {
      const field = formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]');
      field?.focus();
      field?.scrollIntoView?.({ block: 'center' });
    }
  }, [fieldErrors, pending]);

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
    (amount, line) =>
      amount + socialOrderWholeToman(line.unitPrice) * socialOrderWholeToman(line.quantity),
    0,
  );
  const requestedReceipt = socialOrderWholeToman(receiptAmount);
  const discountToman = discount.trim() ? parseAdminWholeToman(discount) : 0;
  const payable = discountToman !== null && discountToman < total ? total - discountToman : null;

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

  async function uploadImage(file: File, signal: AbortSignal) {
    if (file.size > ADMIN_MEDIA_UPLOAD_LIMIT_BYTES)
      throw new Error('اندازهٔ تصویر نباید از ۱۰ مگابایت بیشتر باشد.');
    setUploading((current) => current + 1);
    try {
      const body = new FormData();
      body.set('file', file);
      return (await requestSocialIntake<{ id: string }>('images', { method: 'POST', body, signal }))
        .id;
    } finally {
      setUploading((current) => current - 1);
    }
  }

  function buildRequest(form: FormData) {
    const fields: Record<string, string> = {};
    const items = lines.flatMap((line, index) => {
      try {
        return [socialOrderLineInput(line, index)];
      } catch (issue) {
        if (!(issue instanceof SocialIntakeError)) throw issue;
        Object.assign(fields, issue.fields);
        return [];
      }
    });
    if (total > maxToman) fields['order.items'] = 'جمع سفارش خارج از محدودهٔ تومان قابل ثبت است.';
    if (discount.trim() && payable === null)
      fields['order.discountToman'] = 'تخفیف را به تومان و کمتر از جمع اقلام وارد کنید.';
    if (!carrier) fields['order.shippingCarrierId'] = 'روش ارسال را انتخاب کنید.';
    const receivedAt = paymentTehranTimestamp(readText(form, 'socialOrderDate'));
    const socialOrderDate = receivedAt.slice(0, 10);
    if (!receivedAt || +new Date(receivedAt) > Date.now())
      fields['order.socialOrderDate'] = 'تاریخ و ساعت سفارش را انتخاب کنید. زمان آینده مجاز نیست.';
    const number = normalizedPhone(phone);
    const recipientPhone = normalizedPhone(readText(form, 'recipientPhone'));
    const postalCode = toAsciiDigits(readText(form, 'postalCode')).replace(/\s/g, '');
    if (!iranianMobile.test(number))
      fields['order.customer.phone'] = 'شمارهٔ همراه مشتری معتبر نیست.';
    if (!firstName.trim()) fields['order.customer.firstName'] = 'نام مشتری را وارد کنید.';
    if (!lastName.trim()) fields['order.customer.lastName'] = 'نام خانوادگی مشتری را وارد کنید.';
    if (recipientPhone && !iranianMobile.test(recipientPhone))
      fields['order.shippingAddress.phone'] = 'شمارهٔ همراه گیرنده معتبر نیست.';
    if (!province) fields['order.shippingAddress.province'] = 'استان را انتخاب کنید.';
    if (!cityOptionsFor(province).some(({ value }) => value === city))
      fields['order.shippingAddress.city'] = 'شهر را از فهرست استان انتخاب کنید.';
    if (postalCode && !/^\d{10}$/.test(postalCode))
      fields['order.shippingAddress.postalCode'] = 'کد پستی باید ده رقم باشد.';
    const address = readText(form, 'address');
    if (address.length < 5)
      fields['order.shippingAddress.addressLine'] = 'نشانی کامل را وارد کنید.';
    const order: SocialOrderInput = {
      requestId: (requestId.current ??= globalThis.crypto.randomUUID()),
      channel,
      socialOrderDate,
      customer: { firstName: firstName.trim(), lastName: lastName.trim(), phone: number },
      shippingAddress: {
        recipientName: readText(form, 'recipientName') || `${firstName.trim()} ${lastName.trim()}`,
        phone: recipientPhone || number,
        province,
        city,
        addressLine: address,
        postalCode: postalCode || undefined,
      },
      shippingCarrierId: carrier,
      shippingPriority: priority,
      socialContact: readText(form, 'socialContact') || undefined,
      customerNote: readText(form, 'notes') || undefined,
      customerSmsEnabled: form.get('sendSms') === 'on',
      ...(discountToman ? { discountToman } : {}),
      items,
    };
    const duplicateReason = readText(form, 'duplicateReason');
    if (duplicate && duplicateReason.length < 3)
      fields.duplicateReason = 'دلیل ادامه پس از هشدار را وارد کنید.';
    if (!requestedReceipt || (payable !== null && requestedReceipt > payable))
      fields['receipt.amountToman'] = 'مبلغ دریافتی باید مثبت و حداکثر برابر مبلغ نهایی باشد.';
    if (!accountId) fields['receipt.accountId'] = 'حساب مقصد را انتخاب کنید.';
    if (!receiptFile) fields['receipt.file'] = 'تصویر رسید را بارگذاری کنید.';
    else if (receiptFile.size > ADMIN_MEDIA_UPLOAD_LIMIT_BYTES)
      fields['receipt.file'] = 'اندازهٔ رسید نباید از ۱۰ مگابایت بیشتر باشد.';
    const bankReference = readText(form, 'bankReference') || undefined;
    if (
      bankReference &&
      !/^[A-Za-z0-9][A-Za-z0-9-]{2,118}[A-Za-z0-9]$/.test(toAsciiDigits(bankReference))
    )
      fields['receipt.bankReference'] =
        'مرجع گردش بانک را با حروف انگلیسی، رقم یا خط تیره وارد کنید.';
    if (Object.keys(fields).length)
      throw new SocialIntakeError(400, 'فیلدهای مشخص‌شده در فرم سفارش را بررسی کنید.', fields);
    const receipt = {
      requestId: (receiptId.current ??= globalThis.crypto.randomUUID()),
      amountToman: requestedReceipt,
      accountId,
      bankReference,
      receivedAt,
    };
    const body = new FormData();
    body.set(
      'input',
      JSON.stringify({ order, receipt, duplicateReason: duplicateReason || undefined }),
    );
    if (receiptFile) body.set('receipt', receiptFile);
    return body;
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canConfirm || !canSelectAccount || submitting.current || uploading) return;
    setError('');
    setFieldErrors({});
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
      if (issue instanceof SocialIntakeError) setFieldErrors(issue.fields);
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
          {result.status === 'PROCESSING' && <p>سفارش وارد مرحلهٔ آماده‌سازی شد.</p>}
          <ButtonLink href={`/orders/${encodeURIComponent(result.id)}`}>مشاهدهٔ سفارش</ButtonLink>
        </div>
      </Card>
    );

  return (
    <form
      ref={formRef}
      className="mt-6 space-y-4"
      onSubmit={(event) => void submit(event)}
      noValidate
    >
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
                errors={fieldErrors}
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
            {fieldErrors['order.items'] && (
              <Alert tone="danger">{fieldErrors['order.items']}</Alert>
            )}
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
            <DualCalendarPicker
              name="socialOrderDate"
              label="تاریخ و ساعت سفارش (وقت تهران)"
              defaultValue={orderTime}
              error={fieldErrors['order.socialOrderDate'] ?? fieldErrors['receipt.receivedAt']}
              required
            />
            <FormField
              id="social-channel"
              label="کانال سفارش"
              error={fieldErrors['order.channel']}
              required
            >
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
            <FormField
              id="social-contact"
              label="نام کاربری یا پیوند پروفایل"
              error={fieldErrors['order.socialContact']}
            >
              {(control) => <Input {...control} name="socialContact" maxLength={160} />}
            </FormField>
            <div className="flex items-end gap-2">
              <FormField
                id="social-phone"
                label="شمارهٔ همراه مشتری"
                error={fieldErrors['order.customer.phone']}
                required
              >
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
            <FormField
              id="social-first-name"
              label="نام"
              error={fieldErrors['order.customer.firstName']}
              required
            >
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
            <FormField
              id="social-last-name"
              label="نام خانوادگی"
              error={fieldErrors['order.customer.lastName']}
              required
            >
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
            <FormField
              id="social-notes"
              label="توضیحات سفارش"
              error={fieldErrors['order.customerNote']}
            >
              {(control) => <Textarea {...control} name="notes" maxLength={1000} rows={2} />}
            </FormField>
            <Checkbox
              id="social-sms"
              name="sendSms"
              label="فعال بودن پیامک مراحل بعدی سفارش"
              description="ارسال پیامک هر مرحله در تکمیل سفارش قابل تنظیم است."
              defaultChecked
            />
          </div>
        </Card>
        <Card title="ارسال">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <FormField
              id="social-carrier"
              label="روش ارسال پس‌کرایه"
              error={fieldErrors['order.shippingCarrierId']}
              required
            >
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
            <FormField
              id="social-priority"
              label="اولویت ارسال"
              error={fieldErrors['order.shippingPriority']}
            >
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
                ['recipientName', 'نام گیرنده', 'recipientName', 150],
                ['recipientPhone', 'شمارهٔ همراه گیرنده', 'phone', 20],
                ['postalCode', 'کد پستی (اختیاری)', 'postalCode', 12],
              ] as const
            ).map(([name, label, field, maxLength]) => (
              <FormField
                key={name}
                id={`social-${name}`}
                label={label}
                error={fieldErrors[`order.shippingAddress.${field}`]}
              >
                {(control) => (
                  <Input
                    {...control}
                    name={name}
                    maxLength={maxLength}
                    inputMode={
                      name === 'postalCode' || name === 'recipientPhone' ? 'numeric' : undefined
                    }
                  />
                )}
              </FormField>
            ))}
            <FormField
              id="social-province"
              label="استان"
              error={fieldErrors['order.shippingAddress.province']}
              required
            >
              {(control) => (
                <Select
                  {...control}
                  value={province}
                  options={PROVINCE_OPTIONS}
                  onValueChange={(value) => {
                    setProvince(value);
                    setCity('');
                  }}
                  required
                />
              )}
            </FormField>
            <FormField
              id="social-city"
              label="شهر"
              error={fieldErrors['order.shippingAddress.city']}
              required
            >
              {(control) => (
                <Select
                  {...control}
                  value={city}
                  options={cityOptionsFor(province)}
                  onValueChange={setCity}
                  disabled={!province}
                  required
                />
              )}
            </FormField>
            <FormField
              id="social-address"
              label="نشانی"
              error={fieldErrors['order.shippingAddress.addressLine']}
              required
            >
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
            <p className="font-bold">جمع اقلام {formatAdminToman(total)}</p>
            <FormField
              id="social-order-discount"
              label="تخفیف کل فاکتور (تومان)"
              className="max-w-sm"
              error={fieldErrors['order.discountToman']}
            >
              {(control) => (
                <MoneyInput
                  {...control}
                  value={discount}
                  wholeToman
                  onChange={(event) => setDiscount(event.target.value)}
                />
              )}
            </FormField>
            {payable !== null && (
              <p className="font-bold">مبلغ نهایی {formatAdminToman(payable)}</p>
            )}
            {canSelectAccount ? (
              <>
                {accountError && <Alert tone="danger">{accountError}</Alert>}
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  <FormField
                    id="social-receipt-amount"
                    label="مبلغ دریافتی (تومان)"
                    error={fieldErrors['receipt.amountToman']}
                    required
                  >
                    {(control) => (
                      <MoneyInput
                        {...control}
                        value={receiptAmount}
                        required
                        onChange={(event) => setReceiptAmount(event.target.value)}
                      />
                    )}
                  </FormField>
                  {accounts ? (
                    <FinanceAccountPicker
                      accounts={accounts}
                      purpose="SOCIAL_RECEIPT"
                      value={accountId}
                      fieldError={fieldErrors['receipt.accountId']}
                      required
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
                  <SocialImageField
                    id="social-receipt-file"
                    documentPreview
                    fieldError={fieldErrors['receipt.file']}
                    imageLabel="تصویر رسید بانکی"
                    required
                    file={receiptFile}
                    uploadedLabel={
                      pending ? 'در حال ارسال همراه سفارش…' : 'آمادهٔ ارسال با ثبت سفارش'
                    }
                    onSelect={setReceiptFile}
                    onRemove={() => setReceiptFile(null)}
                  />
                </div>
                {payable !== null && requestedReceipt > 0 && requestedReceipt <= payable && (
                  <p>مانده پس از ثبت {formatAdminToman(payable - requestedReceipt)}</p>
                )}
                <div className="grid gap-3 sm:grid-cols-2">
                  <FormField
                    id="social-bank-reference"
                    label="مرجع گردش بانکی (اختیاری)"
                    error={fieldErrors['receipt.bankReference']}
                  >
                    {(control) => (
                      <Input {...control} name="bankReference" minLength={4} maxLength={120} />
                    )}
                  </FormField>
                </div>
              </>
            ) : (
              <Alert tone="warning">ثبت سفارش به دسترسی انتخاب حساب مالی نیاز دارد.</Alert>
            )}
            {!canConfirm && (
              <Alert tone="warning">ثبت پرداخت به مجوز تغییر وضعیت سفارش نیاز دارد.</Alert>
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
          <FormField
            id="social-duplicate-reason"
            label="دلیل ادامهٔ ثبت سفارش مشابه"
            error={fieldErrors.duplicateReason}
            required
          >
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
        disabled={!options || !canSelectAccount || !canConfirm || uploading > 0}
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
