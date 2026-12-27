import { afterEach, expect, it, vi } from 'vitest';

import {
  addressRecipient,
  completeAddressIdentity,
  recipientDraft,
} from './address-recipient-fields';

afterEach(() => vi.unstubAllGlobals());

it('completes only the account identity when someone else receives the delivery', async () => {
  const profile = { phone: '+989123456789', firstName: 'نام حساب', lastName: null };
  const draft = {
    ...recipientDraft(),
    self: false,
    accountLastName: 'نام خانوادگی حساب',
    firstName: 'نام گیرنده',
    lastName: 'نام خانوادگی گیرنده',
    phone: '۰۹۱۲۳۴۵۶۷۸۸',
  };
  const saved = { ...profile, lastName: draft.accountLastName };
  const fetchMock = vi.fn(async () => Response.json(saved));
  vi.stubGlobal('fetch', fetchMock);

  expect(await completeAddressIdentity(draft, profile)).toEqual(saved);
  expect(fetchMock).toHaveBeenCalledWith(
    '/api/profile',
    expect.objectContaining({
      method: 'PATCH',
      body: JSON.stringify({
        firstName: profile.firstName,
        lastName: draft.accountLastName,
        completeMissingName: true,
      }),
    }),
  );
  expect(addressRecipient(draft, saved)).toEqual({
    recipientName: 'نام گیرنده نام خانوادگی گیرنده',
    phone: '09123456788',
  });
  expect(addressRecipient({ ...draft, self: true }, saved)).toEqual({
    recipientName: 'نام حساب نام خانوادگی حساب',
    phone: '+989123456789',
  });
});

it('keeps the previous recipient intact on edit and rejects incomplete new guest names', async () => {
  const profile = { phone: '+989123456789', firstName: 'نام', lastName: 'خانوادگی' };
  const draft = recipientDraft({ recipientName: 'نام ذخیره‌شده قبلی', phone: '09123456788' });
  expect(await completeAddressIdentity(draft, profile)).toEqual(profile);
  expect(addressRecipient(draft, profile)).toEqual({
    recipientName: 'نام ذخیره‌شده قبلی',
    phone: '09123456788',
  });
  await expect(
    completeAddressIdentity({ ...draft, savedName: undefined, lastName: '' }, profile),
  ).rejects.toThrow('نام و نام خانوادگی گیرنده را کامل وارد کنید.');
});
