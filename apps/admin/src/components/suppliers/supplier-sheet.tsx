'use client';

import { useRouter } from 'next/navigation';
import { type FormEvent, useId, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { BottomSheet, BottomSheetContent, BottomSheetTrigger } from '@/components/ui/bottom-sheet';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { DualCalendarPicker } from '@/components/ui/dual-calendar-picker';
import { Input } from '@/components/ui/form-control';
import { FormField } from '@/components/ui/form-field';
import { toAsciiDigits, toPersianDigits } from '@/lib/presentation/formatters';
import { apiError, requestJson } from '@/lib/suppliers/supplier-mutation';
import { parseSupplier, type AdminSupplier } from '@/lib/suppliers/suppliers-model';

export const workingDays = [
  [6, 'شنبه'],
  [7, 'یکشنبه'],
  [1, 'دوشنبه'],
  [2, 'سه‌شنبه'],
  [3, 'چهارشنبه'],
  [4, 'پنجشنبه'],
  [5, 'جمعه'],
] as const;

function optionalText(form: FormData, key: string) {
  return String(form.get(key) ?? '').trim() || null;
}

export function SupplierForm({
  formId,
  supplier,
  onSaved,
  onPendingChange,
}: Readonly<{
  formId: string;
  supplier?: AdminSupplier;
  onSaved: (supplier: AdminSupplier | null) => void;
  onPendingChange: (pending: boolean) => void;
}>) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    event.stopPropagation();
    const formData = new FormData(event.currentTarget);
    const code = toAsciiDigits(String(formData.get('code') ?? ''))
      .trim()
      .toUpperCase();
    const name = String(formData.get('name') ?? '').trim();
    const contactName = String(formData.get('contactName') ?? '').trim();
    const phone = toAsciiDigits(String(formData.get('phone') ?? '')).replace(/[\s-]/g, '');
    if (!name) return setError('نام تأمین‌کننده الزامی است.');
    const preparation = toAsciiDigits(String(formData.get('preparationDays') ?? '').trim());
    if (preparation && (!/^\d+$/.test(preparation) || Number(preparation) > 365)) {
      return setError('زمان آماده‌سازی باید عدد صحیحی بین صفر تا ۳۶۵ روز باشد.');
    }
    if (phone && !/^\+?\d{5,20}$/.test(phone)) return setError('شماره تماس معتبر نیست.');
    setError(null);
    onPendingChange(true);
    try {
      const response = await requestJson(
        supplier ? `/api/pricing/suppliers/${supplier.id}` : '/api/pricing/suppliers',
        supplier ? 'PATCH' : 'POST',
        {
          code: code || undefined,
          name,
          contactName: contactName || (supplier ? null : undefined),
          phone: phone || (supplier ? null : undefined),
          city: optionalText(formData, 'city'),
          address: optionalText(formData, 'address'),
          website: optionalText(formData, 'website'),
          preparationDays: preparation ? Number(preparation) : null,
          workingDays: formData.getAll('workingDays').map(Number),
          pausedUntil: optionalText(formData, 'pausedUntil'),
          isActive: formData.get('isActive') === 'on',
        },
      );
      onSaved(parseSupplier(response));
      router.refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : apiError(null));
    } finally {
      onPendingChange(false);
    }
  }

  return (
    <form id={formId} onSubmit={(event) => void submit(event)} className="space-y-4">
      {error ? (
        <Alert tone="danger" title="ذخیره تأمین‌کننده ناموفق بود">
          {error}
        </Alert>
      ) : null}
      {supplier?.active ? null : supplier ? (
        <Alert tone="warning">تأمین‌کننده غیرفعال برای قیمت‌گذاری جدید قابل انتخاب نیست.</Alert>
      ) : null}
      <FormField id={`${formId}-name`} label="نام تأمین‌کننده" required>
        {(props) => (
          <Input
            {...props}
            name="name"
            defaultValue={supplier?.name}
            placeholder="مثلاً نقره‌سازی پارس"
            required
          />
        )}
      </FormField>
      <FormField
        id={`${formId}-code`}
        label="کد تأمین‌کننده"
        hint="در صورت خالی بودن، خودکار ساخته می‌شود"
      >
        {(props) => (
          <Input
            {...props}
            name="code"
            defaultValue={supplier ? toPersianDigits(supplier.code) : ''}
            placeholder="مثلاً SUP-01"
            dir="ltr"
            maxLength={64}
          />
        )}
      </FormField>
      <FormField id={`${formId}-contact`} label="نام مسئول ارتباط">
        {(props) => (
          <Input
            {...props}
            name="contactName"
            defaultValue={supplier?.contactName ?? ''}
            placeholder="نام و نام خانوادگی"
          />
        )}
      </FormField>
      <FormField id={`${formId}-phone`} label="شماره تماس">
        {(props) => (
          <Input
            {...props}
            name="phone"
            defaultValue={supplier?.phone ? toPersianDigits(supplier.phone) : ''}
            placeholder="مثلاً ۰۹۱۲۱۲۳۴۵۶۷"
            inputMode="tel"
            dir="ltr"
            onChange={(event) => {
              event.currentTarget.value = toPersianDigits(toAsciiDigits(event.currentTarget.value));
            }}
          />
        )}
      </FormField>
      <FormField id={`${formId}-city`} label="شهر">
        {(props) => (
          <Input {...props} name="city" defaultValue={supplier?.city ?? ''} maxLength={100} />
        )}
      </FormField>
      <FormField id={`${formId}-address`} label="آدرس">
        {(props) => (
          <Input {...props} name="address" defaultValue={supplier?.address ?? ''} maxLength={500} />
        )}
      </FormField>
      <FormField id={`${formId}-website`} label="وب‌سایت">
        {(props) => (
          <Input
            {...props}
            type="url"
            name="website"
            defaultValue={supplier?.website ?? ''}
            dir="ltr"
            maxLength={2048}
          />
        )}
      </FormField>
      <FormField id={`${formId}-preparation`} label="زمان آماده‌سازی پیش‌فرض (روز)">
        {(props) => (
          <Input
            {...props}
            name="preparationDays"
            inputMode="numeric"
            defaultValue={
              supplier?.preparationDays == null ? '' : toPersianDigits(supplier.preparationDays)
            }
          />
        )}
      </FormField>
      <fieldset className="space-y-2">
        <legend className="text-sm font-bold">روزهای کاری</legend>
        <p className="text-sm text-[var(--admin-color-muted)]">
          در صورت خالی بودن، الگوی روزهای کاری ثبت نمی‌شود.
        </p>
        <div className="grid gap-2 sm:grid-cols-2">
          {workingDays.map(([day, label]) => (
            <Checkbox
              key={day}
              id={`${formId}-day-${day}`}
              name="workingDays"
              value={String(day)}
              label={label}
              defaultChecked={supplier?.workingDays?.includes(day)}
            />
          ))}
        </div>
      </fieldset>
      <DualCalendarPicker
        kind="date"
        name="pausedUntil"
        label="تعطیلی موقت تا تاریخ"
        defaultValue={supplier?.pausedUntil ?? ''}
      />
      <Checkbox
        id={`${formId}-active`}
        name="isActive"
        label="تأمین‌کننده فعال باشد"
        description="با غیرفعال‌سازی، اتصال‌های فعال و وضعیت منتخب محصولات نیز غیرفعال می‌شوند."
        defaultChecked={supplier?.active ?? true}
      />
    </form>
  );
}

export function SupplierSheet({
  supplier,
  triggerLabel,
  onCreated,
}: Readonly<{
  supplier?: AdminSupplier;
  triggerLabel: string;
  onCreated?: (supplier: AdminSupplier) => void;
}>) {
  const formId = useId();
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  return (
    <BottomSheet open={open} onOpenChange={setOpen}>
      <BottomSheetTrigger asChild>
        <Button variant={supplier ? 'outline' : 'primary'} size="sm">
          {triggerLabel}
        </Button>
      </BottomSheetTrigger>
      <BottomSheetContent
        title={supplier ? `ویرایش ${supplier.name}` : 'افزودن تأمین‌کننده'}
        description="مشخصات ارتباطی و وضعیت همکاری را ثبت کنید."
        footer={
          <>
            <Button variant="outline" disabled={pending} onClick={() => setOpen(false)}>
              انصراف
            </Button>
            <Button type="submit" form={formId} loading={pending}>
              ذخیره تأمین‌کننده
            </Button>
          </>
        }
      >
        <SupplierForm
          formId={formId}
          supplier={supplier}
          onSaved={(created) => {
            if (created?.active && onCreated) onCreated(created);
            setOpen(false);
          }}
          onPendingChange={setPending}
        />
      </BottomSheetContent>
    </BottomSheet>
  );
}
