'use client';

import * as DialogPrimitive from '@radix-ui/react-dialog';
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';

import type { CustomerAddress } from '@/components/account/account-types';
import { readResponseError, toPersianDigits } from '@/components/account/account-types';
import {
  AddressRecipientFields,
  addressRecipient,
  completeAddressIdentity,
  recipientDraft,
  type RecipientProfile,
} from '@/components/account/address-recipient-fields';
import { Button } from '@/components/ui/button';
import { Input, Textarea } from '@/components/ui/form-control';
import { FormField } from '@/components/ui/form-field';
import { Select } from '@/components/ui/select';
import { cityOptionsFor, PROVINCE_OPTIONS } from '@/lib/checkout/iran-locations';
import { cn } from '@/lib/ui/cn';

type AddressDraft = Omit<
  CustomerAddress,
  'id' | 'isDefault' | 'createdAt' | 'updatedAt' | 'recipientName' | 'phone'
>;

const EMPTY_ADDRESS: AddressDraft = {
  title: '',
  province: '',
  city: '',
  addressLine: '',
  postalCode: '',
};

function asciiDigits(value: string): string {
  return value
    .replace(/[۰-۹]/g, (digit) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(digit)))
    .replace(/[٠-٩]/g, (digit) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)))
    .replace(/\D/g, '');
}

type AccountAddressesPanelProps = Readonly<{
  addresses: CustomerAddress[];
  profilePhone: string;
  profile?: RecipientProfile;
  reloadAddresses: () => Promise<void>;
}>;

export function AccountAddressesPanel({
  addresses,
  profilePhone,
  profile,
  reloadAddresses,
}: AccountAddressesPanelProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [draft, setDraft] = useState<AddressDraft>(EMPTY_ADDRESS);
  const [recipient, setRecipient] = useState(() => recipientDraft());
  const [completedProfile, setCompletedProfile] = useState<RecipientProfile>();
  const identity = completedProfile ??
    profile ?? { phone: profilePhone, firstName: null, lastName: null };
  const [submitting, setSubmitting] = useState(false);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [deleteCandidateId, setDeleteCandidateId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const [editRequest, setEditRequest] = useState(0);

  useEffect(() => {
    if (!showForm || !editingId || editRequest === 0) return;
    const frame = window.requestAnimationFrame(() => {
      const form = formRef.current;
      if (!form) return;
      const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      form.scrollIntoView?.({ block: 'start', behavior: reduceMotion ? 'instant' : 'smooth' });
      form.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [showForm, editingId, editRequest]);

  const cityOptions = useMemo(() => cityOptionsFor(draft.province), [draft.province]);
  const deleteCandidate = addresses.find((address) => address.id === deleteCandidateId) ?? null;

  function update<Key extends keyof AddressDraft>(key: Key, value: AddressDraft[Key]) {
    setDraft((current) => ({ ...current, [key]: toPersianDigits(value) }));
  }

  function startCreate() {
    setEditingId(null);
    setRecipient(recipientDraft());
    setDraft(EMPTY_ADDRESS);
    setError(null);
    setShowForm(true);
  }

  function startEdit(address: CustomerAddress) {
    setEditingId(address.id);
    setRecipient(recipientDraft(address));
    setDraft({
      title: toPersianDigits(address.title),
      province: toPersianDigits(address.province),
      city: toPersianDigits(address.city),
      addressLine: toPersianDigits(address.addressLine),
      postalCode: toPersianDigits(address.postalCode),
    });
    setError(null);
    setShowForm(true);
    setEditRequest((request) => request + 1);
  }

  async function mutate(url: string, init: RequestInit) {
    const response = await fetch(url, init);
    if (!response.ok) throw new Error(await readResponseError(response));
    await reloadAddresses();
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setError(null);

    try {
      const completed = await completeAddressIdentity(recipient, identity);
      setCompletedProfile(completed);
      await mutate(editingId ? `/api/profile/addresses/${editingId}` : '/api/profile/addresses', {
        method: editingId ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...draft,
          ...addressRecipient(recipient, completed),
          postalCode: asciiDigits(draft.postalCode),
        }),
      });
      setShowForm(false);
      setEditingId(null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'ذخیره آدرس انجام نشد.');
    } finally {
      setSubmitting(false);
    }
  }

  async function setDefault(addressId: string) {
    setPendingId(addressId);
    setError(null);
    try {
      await mutate(`/api/profile/addresses/${addressId}/default`, { method: 'PATCH' });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'تغییر آدرس پیش‌فرض انجام نشد.');
    } finally {
      setPendingId(null);
    }
  }

  async function remove(addressId: string) {
    setPendingId(addressId);
    setError(null);
    try {
      await mutate(`/api/profile/addresses/${addressId}`, { method: 'DELETE' });
      setDeleteCandidateId(null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'حذف آدرس انجام نشد.');
    } finally {
      setPendingId(null);
    }
  }

  return (
    <section aria-labelledby="account-addresses-heading">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[var(--sf-color-border)] pb-5">
        <div>
          <h2 id="account-addresses-heading" className="text-2xl font-medium">
            آدرس‌ها
          </h2>
          <p className="mt-2 text-sm leading-7 text-[var(--sf-color-muted)]">
            آدرس‌های تحویل سفارش را مدیریت کنید.
          </p>
        </div>
        <Button type="button" variant="outline" onClick={startCreate}>
          افزودن آدرس جدید
        </Button>
      </div>

      {error && !deleteCandidate ? (
        <p role="alert" className="mt-5 text-sm text-red-700">
          {error}
        </p>
      ) : null}

      <div
        data-testid="address-form-transition"
        aria-hidden={!showForm}
        inert={!showForm ? true : undefined}
        className={cn(
          'grid transition-[grid-template-rows,opacity,margin] duration-300 ease-out motion-reduce:transition-none',
          showForm
            ? 'mt-6 grid-rows-[1fr] opacity-100'
            : 'pointer-events-none mt-0 grid-rows-[0fr] opacity-0',
        )}
      >
        <div className="min-h-0 overflow-hidden">
          <form
            ref={formRef}
            tabIndex={-1}
            aria-label={editingId ? 'ویرایش آدرس' : 'افزودن آدرس'}
            onSubmit={submit}
            className="grid scroll-mt-32 gap-5 border border-[var(--sf-color-border)] p-5 sm:grid-cols-2"
          >
            <FormField id="address-title" label="عنوان آدرس" required>
              {(props) => (
                <Input
                  {...props}
                  value={draft.title}
                  onChange={(event) => update('title', event.target.value)}
                  placeholder="مثلاً خانه یا محل کار"
                  required
                />
              )}
            </FormField>
            <AddressRecipientFields
              prefix="address-recipient"
              draft={recipient}
              profile={identity}
              onChange={setRecipient}
            />
            <FormField id="address-postal-code" label="کد پستی" required>
              {(props) => (
                <Input
                  {...props}
                  value={draft.postalCode}
                  onChange={(event) => update('postalCode', event.target.value)}
                  placeholder="کد پستی ۱۰ رقمی"
                  inputMode="numeric"
                  dir="ltr"
                  pattern="[0-9۰-۹]{10}"
                  required
                />
              )}
            </FormField>
            <FormField id="address-province" label="استان" required>
              {(props) => (
                <Select
                  {...props}
                  value={draft.province}
                  onValueChange={(value) =>
                    setDraft((current) => ({ ...current, province: value, city: '' }))
                  }
                  options={PROVINCE_OPTIONS}
                  placeholder="استان را انتخاب کنید"
                  required
                />
              )}
            </FormField>
            <FormField id="address-city" label="شهر" required>
              {(props) => (
                <Select
                  {...props}
                  value={draft.city}
                  onValueChange={(value) => update('city', value)}
                  options={cityOptions}
                  placeholder="شهر را انتخاب کنید"
                  disabled={!draft.province}
                  required
                />
              )}
            </FormField>
            <FormField id="address-line" label="نشانی کامل" required className="sm:col-span-2">
              {(props) => (
                <Textarea
                  {...props}
                  value={draft.addressLine}
                  onChange={(event) => update('addressLine', event.target.value)}
                  placeholder="خیابان، کوچه، پلاک، واحد و توضیحات لازم برای تحویل"
                  required
                />
              )}
            </FormField>
            <div className="flex flex-wrap gap-3 sm:col-span-2">
              <Button type="submit" loading={submitting}>
                ذخیره آدرس
              </Button>
              <Button type="button" variant="ghost" onClick={() => setShowForm(false)}>
                انصراف
              </Button>
            </div>
          </form>
        </div>
      </div>

      {addresses.length === 0 && !showForm ? (
        <p className="py-14 text-center text-sm text-[var(--sf-color-muted)]">
          هنوز آدرسی ذخیره نکرده‌اید.
        </p>
      ) : (
        <ul className="grid gap-4 pt-6 sm:grid-cols-2">
          {addresses.map((address) => (
            <li key={address.id} className="border border-[var(--sf-color-border)] p-5">
              <div className="flex items-center justify-between gap-3">
                <h3 className="text-lg font-medium">{toPersianDigits(address.title)}</h3>
                {address.isDefault ? (
                  <span className="bg-[var(--sf-color-ink)] px-2 py-1 text-xs text-white">
                    پیش‌فرض
                  </span>
                ) : null}
              </div>
              <p className="mt-4 text-sm font-medium">{toPersianDigits(address.recipientName)}</p>
              <p className="mt-2 text-sm leading-7 text-[var(--sf-color-muted)]">
                {toPersianDigits(address.province)}، {toPersianDigits(address.city)}،{' '}
                {toPersianDigits(address.addressLine)}
              </p>
              <p className="mt-2 text-xs text-[var(--sf-color-subtle)]" dir="ltr">
                {toPersianDigits(address.phone)} · {toPersianDigits(address.postalCode)}
              </p>
              <div className="mt-5 flex flex-wrap gap-2 border-t border-[var(--sf-color-border)] pt-4">
                <Button type="button" size="sm" variant="text" onClick={() => startEdit(address)}>
                  ویرایش
                </Button>
                {!address.isDefault ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="text"
                    loading={pendingId === address.id}
                    onClick={() => void setDefault(address.id)}
                  >
                    انتخاب به‌عنوان پیش‌فرض
                  </Button>
                ) : null}
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={pendingId === address.id}
                  onClick={() => {
                    setError(null);
                    setDeleteCandidateId(address.id);
                  }}
                >
                  حذف
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}

      <DialogPrimitive.Root
        open={deleteCandidate !== null}
        onOpenChange={(open) => {
          if (!open && pendingId !== deleteCandidateId) {
            setDeleteCandidateId(null);
            setError(null);
          }
        }}
      >
        <DialogPrimitive.Portal>
          <DialogPrimitive.Overlay className="fixed inset-0 z-[90] bg-black/45 backdrop-blur-[2px]" />
          <DialogPrimitive.Content
            dir="rtl"
            className="fixed left-1/2 top-1/2 z-[100] w-[min(27rem,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 rounded-[var(--sf-radius-lg)] border border-[var(--sf-color-border)] bg-[var(--sf-color-canvas)] p-6 shadow-2xl outline-none sm:p-8"
          >
            <DialogPrimitive.Title className="text-xl font-bold">حذف آدرس</DialogPrimitive.Title>
            <DialogPrimitive.Description className="mt-3 text-sm leading-7 text-[var(--sf-color-muted)]">
              آدرس «{toPersianDigits(deleteCandidate?.title ?? '')}» حذف شود؟ این عملیات قابل بازگشت
              نیست.
            </DialogPrimitive.Description>

            {error ? (
              <p role="alert" className="mt-4 text-sm text-red-700">
                {error}
              </p>
            ) : null}

            <div className="mt-7 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
              <DialogPrimitive.Close asChild>
                <Button type="button" variant="outline" disabled={pendingId === deleteCandidateId}>
                  انصراف
                </Button>
              </DialogPrimitive.Close>
              <Button
                type="button"
                loading={pendingId === deleteCandidateId}
                onClick={() => deleteCandidate && void remove(deleteCandidate.id)}
              >
                تأیید حذف
              </Button>
            </div>
          </DialogPrimitive.Content>
        </DialogPrimitive.Portal>
      </DialogPrimitive.Root>
    </section>
  );
}
