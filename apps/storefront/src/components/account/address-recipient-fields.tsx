'use client';

import type { CustomerProfile } from '@/components/account/account-types';
import { readResponseError, toPersianDigits } from '@/components/account/account-types';
import { Input } from '@/components/ui/form-control';
import { FormField } from '@/components/ui/form-field';

export type RecipientProfile = Pick<CustomerProfile, 'firstName' | 'lastName' | 'phone'>;
export type RecipientDraft = {
  accountFirstName?: string;
  accountLastName?: string;
  self: boolean;
  firstName: string;
  lastName: string;
  phone: string;
  savedName?: string;
};

export function recipientDraft(saved?: { recipientName: string; phone: string }): RecipientDraft {
  const name = saved?.recipientName.trim() ?? '';
  const [firstName = '', ...rest] = name ? name.split(/\s+/u) : [];
  return {
    self: !saved,
    firstName,
    lastName: rest.join(' '),
    phone: saved?.phone ?? '',
    savedName: saved?.recipientName,
  };
}

function accountNames(draft: RecipientDraft, profile: RecipientProfile | null) {
  return {
    firstName: profile?.firstName?.trim() || draft.accountFirstName?.trim() || '',
    lastName: profile?.lastName?.trim() || draft.accountLastName?.trim() || '',
  };
}

export function addressRecipient(draft: RecipientDraft, profile: RecipientProfile | null) {
  const account = accountNames(draft, profile);
  return {
    recipientName: draft.self
      ? [account.firstName, account.lastName].filter(Boolean).join(' ')
      : (draft.savedName ??
        [draft.firstName.trim(), draft.lastName.trim()].filter(Boolean).join(' ')),
    phone: (draft.self ? (profile?.phone ?? '') : draft.phone)
      .replace(/[۰-۹]/g, (digit) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(digit)))
      .replace(/[٠-٩]/g, (digit) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)))
      .replace(/[^+\d]/g, ''),
  };
}

export function addressRecipientErrors(draft: RecipientDraft, profile: RecipientProfile | null) {
  const names = accountNames(draft, profile);
  const recipient = addressRecipient(draft, profile);
  return {
    'account-first': names.firstName ? undefined : 'نام صاحب حساب را وارد کنید.',
    'account-last': !names.lastName
      ? 'نام خانوادگی صاحب حساب را وارد کنید.'
      : draft.self && recipient.recipientName.length > 150
        ? 'نام و نام خانوادگی در مجموع باید حداکثر ۱۵۰ نویسه باشد.'
        : undefined,
    first:
      !draft.self && !draft.savedName && !draft.firstName.trim()
        ? 'نام گیرنده را وارد کنید.'
        : undefined,
    last:
      !draft.self && !draft.savedName && !draft.lastName.trim()
        ? 'نام خانوادگی گیرنده را وارد کنید.'
        : !draft.self && recipient.recipientName.length > 150
          ? 'نام و نام خانوادگی گیرنده در مجموع باید حداکثر ۱۵۰ نویسه باشد.'
          : undefined,
    phone:
      !draft.self && !/^(?:0|\+98|0098|98)?9\d{9}$/.test(recipient.phone)
        ? 'شمارهٔ همراه معتبر گیرنده را وارد کنید.'
        : undefined,
  };
}

export async function completeAddressIdentity(
  draft: RecipientDraft,
  profile: RecipientProfile | null,
) {
  if (!profile) throw new Error('اطلاعات صاحب حساب در دسترس نیست. دوباره تلاش کنید.');
  const names = accountNames(draft, profile);
  if (!names.firstName || !names.lastName)
    throw new Error('نام و نام خانوادگی صاحب حساب را وارد کنید.');
  if (!draft.self && !draft.savedName && (!draft.firstName.trim() || !draft.lastName.trim())) {
    throw new Error('نام و نام خانوادگی گیرنده را کامل وارد کنید.');
  }
  const recipient = addressRecipient(draft, profile);
  if (
    !/^(?:0|\+98|0098|98)?9\d{9}$/.test(recipient.phone) ||
    recipient.recipientName.length < 2 ||
    recipient.recipientName.length > 150
  ) {
    throw new Error('نام و شماره همراه گیرنده را بررسی کنید.');
  }
  if (profile.firstName?.trim() && profile.lastName?.trim()) return profile;

  const response = await fetch('/api/profile', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...names, completeMissingName: true }),
  });
  if (!response.ok) throw new Error(await readResponseError(response));
  return (await response.json()) as RecipientProfile;
}

export function AddressRecipientFields({
  prefix,
  draft,
  profile,
  onChange,
  errors,
}: {
  prefix: string;
  draft: RecipientDraft;
  profile: RecipientProfile | null;
  onChange: (draft: RecipientDraft) => void;
  errors?: ReturnType<typeof addressRecipientErrors>;
}) {
  return (
    <fieldset className="grid gap-3 sm:col-span-2 sm:grid-cols-2">
      <legend className="mb-2 text-sm font-medium">صاحب حساب و گیرنده</legend>
      <FormField
        id={`${prefix}-account-first`}
        label="نام صاحب حساب"
        error={errors?.['account-first']}
        required
      >
        {(props) => (
          <Input
            {...props}
            value={profile?.firstName?.trim() || (draft.accountFirstName ?? '')}
            readOnly={Boolean(profile?.firstName?.trim())}
            required
            maxLength={100}
            onChange={(event) => onChange({ ...draft, accountFirstName: event.target.value })}
          />
        )}
      </FormField>
      <FormField
        id={`${prefix}-account-last`}
        label="نام خانوادگی صاحب حساب"
        error={errors?.['account-last']}
        required
      >
        {(props) => (
          <Input
            {...props}
            value={profile?.lastName?.trim() || (draft.accountLastName ?? '')}
            readOnly={Boolean(profile?.lastName?.trim())}
            required
            maxLength={100}
            onChange={(event) => onChange({ ...draft, accountLastName: event.target.value })}
          />
        )}
      </FormField>
      <label className="flex items-center gap-2 text-sm sm:col-span-2">
        <input
          type="checkbox"
          className="size-4 accent-[var(--sf-color-ink)]"
          checked={draft.self}
          onChange={(event) => onChange({ ...draft, self: event.target.checked })}
        />
        دریافت‌کننده خودم هستم
      </label>
      {draft.self ? (
        <p className="text-xs text-[var(--sf-color-muted)] sm:col-span-2">
          شمارهٔ همراه گیرنده <bdi dir="ltr">{toPersianDigits(profile?.phone ?? '')}</bdi>
        </p>
      ) : (
        <>
          <FormField id={`${prefix}-first`} label="نام گیرنده" error={errors?.first} required>
            {(props) => (
              <Input
                {...props}
                value={draft.firstName}
                required
                maxLength={100}
                onChange={(event) =>
                  onChange({ ...draft, savedName: undefined, firstName: event.target.value })
                }
              />
            )}
          </FormField>
          <FormField
            id={`${prefix}-last`}
            label="نام خانوادگی گیرنده"
            error={errors?.last}
            required
          >
            {(props) => (
              <Input
                {...props}
                value={draft.lastName}
                required={!draft.savedName}
                maxLength={100}
                onChange={(event) =>
                  onChange({ ...draft, savedName: undefined, lastName: event.target.value })
                }
              />
            )}
          </FormField>
          <FormField
            id={`${prefix}-phone`}
            label="شماره همراه گیرنده"
            error={errors?.phone}
            required
          >
            {(props) => (
              <Input
                {...props}
                dir="ltr"
                type="tel"
                inputMode="tel"
                value={toPersianDigits(draft.phone)}
                required
                maxLength={20}
                onChange={(event) => onChange({ ...draft, phone: event.target.value })}
              />
            )}
          </FormField>
        </>
      )}
    </fieldset>
  );
}
