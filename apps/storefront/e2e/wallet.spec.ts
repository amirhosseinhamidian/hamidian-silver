import { expect, test } from '@playwright/test';
import { SESSION_COOKIE_NAME } from '../src/lib/auth/session-cookie';
import { serializeCart, type CartItem } from '../src/lib/cart/cart-state';
import { formatTomanPrice } from '../src/lib/catalog/presentation';
import { expectNoHorizontalOverflow, waitForClientHydration } from './support/accessibility';

test('keeps the cart checkout action in view without covering wallet credit', async ({ page }) => {
  const desktop = (page.viewportSize()?.width ?? 0) >= 1024;
  if (desktop) await page.setViewportSize({ width: 1440, height: 480 });

  const items: CartItem[] = Array.from({ length: desktop ? 2 : 8 }, (_, index) => ({
    key: `cart-${index}`,
    variantId: `cart-${index}`,
    productSlug: 'silver-ring',
    productName: `انگشتر نقره ${index + 1}`,
    variantLabel: 'سایز ۵۴',
    media: null,
    unitSalePriceToman: 800_000,
    unitCompareAtPriceToman: null,
    platingType: null,
    unitPlatingPriceToman: 0,
    platingLeadTimeDays: 0,
    quantity: 1,
    maxQuantity: 3,
  }));
  await page.addInitScript((cart) => {
    localStorage.setItem('hamidian-storefront-cart-v1', cart);
  }, serializeCart(items));
  await page.route('**/api/cart/review', (route) => route.fulfill({ json: { lines: items } }));
  await page.route('**/api/wallet', (route) =>
    route.fulfill({
      json: { availableToman: 500_000, pendingToman: 0, reservedToman: 0 },
    }),
  );
  await page.route('**/api/cart/wallet-estimate', (route) =>
    route.fulfill({ json: { walletAppliedToman: 150_000 } }),
  );

  await page.goto('/cart');
  const wallet = page.getByRole('region', { name: 'کیف پول سبد خرید' });
  const checkout = page.getByRole('link', { name: 'ثبت سفارش', exact: true });
  await expect(wallet.getByText(/اعتبار قابل استفاده در این سبد تا/)).toBeVisible();
  if (desktop) {
    const summary = page.getByRole('complementary').filter({ has: checkout });
    await summary.evaluate((element) =>
      window.scrollBy(0, element.getBoundingClientRect().top - 60),
    );
    await expect(checkout).toBeInViewport();
    await expect(wallet).toBeInViewport({ ratio: 1 });
    const [summaryBox, walletBox] = await Promise.all([
      summary.boundingBox(),
      wallet.boundingBox(),
    ]);
    expect(summaryBox).not.toBeNull();
    expect(walletBox).not.toBeNull();
    expect(summaryBox!.y + summaryBox!.height).toBeLessThan(walletBox!.y);
    await page.evaluate(() => window.scrollBy(0, 24));
    expect((await summary.boundingBox())?.y).toBeCloseTo(summaryBox!.y, 0);
    expect((await wallet.boundingBox())?.y).toBeCloseTo(walletBox!.y, 0);
  } else {
    await wallet.evaluate((element) =>
      window.scrollBy(0, element.getBoundingClientRect().top - 110),
    );
    await expect(checkout).toBeInViewport();
  }
});

test('shows the amount due to expire and reloads the wallet after a reservation is released', async ({
  page,
}) => {
  const expiresAt = new Date(Date.now() + 86_400_000).toISOString();
  const recordedAt = '2026-11-24T10:30:00.000Z';
  let released = false;
  let smsEnabled = false;
  let expiryInAppEnabled = true;
  let expirySmsEnabled = false;
  let expiryNoticeDays = 7;
  await page.route('**/api/auth/me', (route) => route.fulfill({ json: { phone: '09123456789' } }));
  await page.route('**/api/profile', (route) => route.fulfill({ json: { phone: '09123456789' } }));
  await page.route('**/api/profile/addresses', (route) => route.fulfill({ json: [] }));
  await page.route('**/api/orders', (route) => route.fulfill({ json: { items: [], total: 0 } }));
  await page.route('**/api/wallet', (route) =>
    route.fulfill({
      json: {
        availableToman: released ? 60_000 : 40_000,
        pendingToman: 5_000,
        reservedToman: released ? 0 : 20_000,
        nextExpiryAt: expiresAt,
        nextExpiryToman: 10_000,
      },
    }),
  );
  await page.route('**/api/wallet/ledger?*', (route) =>
    route.fulfill({
      json: {
        page: 1,
        hasMore: false,
        items: [
          {
            id: 'pending-grant',
            kind: 'GRANT',
            recordedAt,
            movements: [
              {
                lotId: 'pending-lot',
                source: 'PURCHASE',
                amountToman: 5_000,
                expiresAt: null,
                toBucket: 'PENDING',
              },
            ],
          },
          {
            id: 'entry',
            kind: released ? 'RELEASE' : 'RESERVE',
            recordedAt,
            movements: [
              {
                lotId: 'lot',
                source: 'PURCHASE',
                originOrderId: 'order',
                reservationOrderId: 'checkout-order',
                amountToman: 20_000,
                expiresAt,
                toBucket: released ? 'AVAILABLE' : 'RESERVED',
              },
            ],
          },
        ],
      },
    }),
  );
  await page.route('**/api/wallet/notifications', (route) => {
    if (route.request().method() === 'PATCH') {
      const preferences = route.request().postDataJSON() as {
        activationSmsEnabled: boolean;
        expiryInAppEnabled: boolean;
        expirySmsEnabled: boolean;
      };
      smsEnabled = preferences.activationSmsEnabled;
      expiryInAppEnabled = preferences.expiryInAppEnabled;
      expirySmsEnabled = preferences.expirySmsEnabled;
    }
    return route.fulfill({
      json: {
        activationSmsEnabled: smsEnabled,
        expiryInAppEnabled,
        expirySmsEnabled,
        expirySmsAvailable: true,
        expirySmsNoticeDays: 7,
        smsAvailable: true,
        expiryReminderAvailable: true,
        expiryNoticeDays,
        activity: [
          { id: 'notice-one', kind: 'ACTIVATE', recordedAt, amountToman: 10_000, expiredToman: 0 },
          {
            id: 'notice-two',
            kind: 'REVERSE_CAPTURE',
            recordedAt,
            amountToman: 5_000,
            expiredToman: 5_000,
          },
        ],
        expiryReminder: expiryInAppEnabled
          ? { urgent: true, amountToman: 10_000, expiresAt, remainingMilliseconds: 86_400_000 }
          : null,
      },
    });
  });
  await page.goto('/account/club/history');
  await waitForClientHydration(page);
  const panel = page.getByRole('region', { name: 'کیف پول', exact: true });
  await expect(panel.getByText('رزرو برای پرداخت')).toBeVisible();
  await expect(panel.getByText('مهلت مصرف از فعال‌سازی شروع می‌شود')).toBeVisible();
  await expect(panel.getByText(/از اعتبار شما تا/)).toContainText(/۱۰.۰۰۰ تومان/);
  await expect(
    panel.getByText(/از اعتبار شما تا/).locator(`time[datetime="${expiresAt}"]`),
  ).toBeVisible();
  await expect(panel.getByText('انقضای اعتبار نزدیک است')).toBeVisible();
  await expect(panel.getByText(/زمان باقی‌مانده/)).toBeVisible();
  const notices = panel.getByRole('list', { name: 'آخرین اعلان‌های کیف پول' });
  await expect(notices.getByText('اعتبار فعال شد')).toHaveCount(1);
  await expect(notices.getByText(/از مبلغ برگشتی منقضی شده است/)).toBeVisible();
  const sms = panel.getByRole('checkbox', { name: 'پیامک فعال‌شدن اعتبار' });
  const expiry = panel.getByRole('checkbox', {
    name: 'یادآوری انقضای اعتبار یک هفته مانده به پایان آن',
  });
  const expirySms = panel.getByRole('checkbox', {
    name: 'پیامک یادآوری انقضا یک هفته مانده به پایان اعتبار',
  });
  await expect(expirySms).not.toBeChecked();
  await expirySms.check();
  await sms.check();
  await expect(sms).toHaveCSS('background-color', 'rgb(17, 17, 17)');
  await expect(expiry).toBeChecked();
  await expiry.focus();
  await page.keyboard.press('Space');
  await expect(expiry).not.toBeChecked();
  await panel.getByRole('button', { name: 'ذخیرهٔ تنظیمات اعلان' }).click();
  await expect(panel.getByText('تنظیمات اعلان ذخیره شد.')).toBeVisible();
  await expect(panel.getByText('انقضای اعتبار نزدیک است')).toHaveCount(0);
  await expect(notices.getByText('اعتبار فعال شد')).toHaveCount(1);
  expect(smsEnabled).toBe(true);
  expect(expirySmsEnabled).toBe(true);
  await expectNoHorizontalOverflow(page);

  released = true;
  expiryNoticeDays = 14;
  await panel.getByRole('button', { name: 'به‌روزرسانی کیف پول' }).click();
  await expect(panel.getByText('آزادسازی رزرو')).toBeVisible();
  await expect(panel.getByText(/۶۰.۰۰۰ تومان/)).toBeVisible();
  await expect(
    panel.getByRole('checkbox', {
      name: 'یادآوری انقضای اعتبار ۱۴ روز مانده به پایان آن',
    }),
  ).not.toBeChecked();
});

test('shows released wallet credit and keeps a late confirmation in review', async ({
  page,
  request,
}) => {
  const mockApi = 'http://127.0.0.1:4311';
  const orderId = '30000000-0000-4000-8000-000000000001';
  const setup = await request.post(`${mockApi}/__e2e/reset`);
  expect(setup.ok()).toBeTruthy();
  type WalletPaymentState = 'pending' | 'expired' | 'reconciliation';
  let state: WalletPaymentState = 'pending';
  async function changePayment(newState: WalletPaymentState) {
    const response = await request.post(`${mockApi}/__e2e/wallet-payment`, {
      data: { state: newState },
    });
    expect(response.ok()).toBeTruthy();
    state = newState;
  }

  try {
    await test.step('sign in through the storefront OTP routes', async () => {
      await page.goto('/privacy');
      const status = await page.evaluate(async () => {
        const phone = '09123456789';
        const headers = { 'Content-Type': 'application/json' };
        const challenge = await fetch('/api/auth/otp/request', {
          method: 'POST',
          headers,
          body: JSON.stringify({ phone }),
        });
        if (!challenge.ok) return { challenge: challenge.status };

        const verification = await fetch('/api/auth/otp/verify', {
          method: 'POST',
          headers,
          body: JSON.stringify({ phone, code: '12345' }),
        });
        return { challenge: challenge.status, verification: verification.status };
      });
      expect(status).toEqual({ challenge: 202, verification: 200 });
      expect(await page.context().cookies(page.url())).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ name: SESSION_COOKIE_NAME, secure: true, httpOnly: true }),
        ]),
      );
    });
    await page.route('**/api/profile', (route) =>
      route.fulfill({ json: { phone: '09123456789' } }),
    );
    await page.route('**/api/profile/addresses', (route) => route.fulfill({ json: [] }));
    await page.route('**/api/orders', (route) => route.fulfill({ json: { items: [], total: 0 } }));
    await page.route('**/api/wallet', (route) =>
      route.fulfill({
        json: {
          availableToman: state === 'pending' ? 40_000 : 60_000,
          pendingToman: 0,
          reservedToman: state === 'pending' ? 20_000 : 0,
          nextExpiryAt: null,
          nextExpiryToman: 0,
        },
      }),
    );
    await page.route('**/api/wallet/ledger?*', (route) =>
      route.fulfill({ json: { page: 1, hasMore: false, items: [] } }),
    );

    await changePayment('pending');
    const paymentPage = `/payment/result?orderId=${orderId}&receipt=1`;
    await page.goto(paymentPage);
    await expect(
      page.getByRole('heading', { name: 'نتیجه پرداخت در حال بررسی است' }),
    ).toBeVisible();
    await expect(page.locator('meta[name="robots"]').first()).toHaveAttribute('content', /noindex/);

    async function walletAvailable(amount: number) {
      await page.goto('/account/club/history');
      await waitForClientHydration(page);
      const wallet = page.getByRole('region', { name: 'کیف پول', exact: true });
      await expect(wallet.getByText(formatTomanPrice(amount), { exact: true })).toBeVisible();
    }
    await walletAvailable(40_000);
    await changePayment('expired');
    await page.goto(paymentPage);
    await expect(page.getByRole('heading', { name: 'پرداخت تکمیل نشد' })).toBeVisible();
    await walletAvailable(60_000);

    await changePayment('reconciliation');
    await page.goto(paymentPage);
    await expect(
      page.getByRole('heading', { name: 'نتیجه پرداخت در حال بررسی است' }),
    ).toBeVisible();
    await page.getByRole('link', { name: 'بررسی وضعیت سفارش' }).click();
    await expect(page.getByRole('heading', { name: 'پرداخت در حال بررسی' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'پرداخت سفارش', exact: true })).toHaveCount(0);
    await expectNoHorizontalOverflow(page);
    await walletAvailable(60_000);
  } finally {
    await request.post(`${mockApi}/__e2e/reset`);
  }
});
