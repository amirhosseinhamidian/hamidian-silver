import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { WalletNotifications } from './wallet-notifications';

afterEach(() => vi.unstubAllGlobals());

it('distinguishes channels and preserves the consent of unavailable SMS channels', async () => {
  const data = {
    activationSmsEnabled: true,
    expiryInAppEnabled: true,
    expirySmsEnabled: true,
    smsAvailable: false,
    expiryReminderAvailable: true,
    expiryNoticeDays: 4,
    expirySmsAvailable: false,
    expirySmsNoticeDays: 2,
    activity: [],
    expiryReminder: null,
  };
  const fetchMock = vi.fn(async () => Response.json(data));
  vi.stubGlobal('fetch', fetchMock);
  render(<WalletNotifications refreshKey={0} />);

  const inApp = await screen.findByRole('checkbox', {
    name: /یادآوری انقضای اعتبار در حساب کاربری/,
  });
  expect(screen.getByText('از ۴ روز مانده به انقضا در حساب نمایش داده می‌شود.')).toBeVisible();
  const sms = screen.getByRole('checkbox', { name: /پیامک یادآوری انقضای اعتبار/ });
  const activation = screen.getByRole('checkbox', { name: /پیامک هنگام فعال‌شدن اعتبار/ });
  expect(sms).toBeDisabled();
  expect(sms).toBeChecked();
  expect(activation).toBeDisabled();
  fireEvent.click(inApp);
  fireEvent.click(screen.getByRole('button', { name: 'ذخیرهٔ تنظیمات اعلان' }));
  await waitFor(() =>
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/wallet/notifications',
      expect.objectContaining({
        method: 'PATCH',
        body: JSON.stringify({ activationSmsEnabled: true, expiryInAppEnabled: false }),
      }),
    ),
  );
});

it('shows the actual lead time when expiry SMS is available', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () =>
      Response.json({
        expiryReminderAvailable: true,
        expiryNoticeDays: 10,
        expirySmsAvailable: true,
        expirySmsNoticeDays: 2,
        activity: [],
      }),
    ),
  );
  render(<WalletNotifications refreshKey={0} />);
  expect(await screen.findByText('۲ روز مانده به انقضا ارسال می‌شود.')).toBeVisible();
  expect(screen.getByText('از ۱۰ روز مانده به انقضا در حساب نمایش داده می‌شود.')).toBeVisible();
  expect(screen.getByRole('checkbox', { name: /پیامک یادآوری انقضای اعتبار/ })).toBeEnabled();
});
