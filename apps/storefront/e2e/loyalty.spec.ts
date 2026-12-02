import { expect, test } from '@playwright/test';
import {
  expectNoHorizontalOverflow,
  expectNoWcagViolations,
  waitForClientHydration,
} from './support/accessibility';

test('shows distinct credit sources and referral review to the signed-in customer', async ({
  page,
}, testInfo) => {
  const nextExpiry = '2027-03-01T10:30:00.000Z';
  let availableToman = 800;
  let pendingToman = 5_000;
  let reservedToman = 2_000;
  let expiredToman = 8_000;
  let hasHistory = true;
  let referralEnabled = true;
  let termsAvailable = true;
  await page.route('**/api/auth/me', (route) => route.fulfill({ json: { phone: '09123456789' } }));
  await page.route('**/api/profile', (route) => route.fulfill({ json: { phone: '09123456789' } }));
  await page.route('**/api/profile/addresses', (route) => route.fulfill({ json: [] }));
  await page.route('**/api/orders', (route) =>
    route.fulfill({
      json: {
        items: [
          {
            id: 'unpaid-order',
            orderNumber: 'HS-1001',
            status: 'PENDING_PAYMENT',
            createdAt: '2026-11-24T10:30:00.000Z',
            grandTotalToman: 20_000,
            items: [],
            payment: { status: 'PENDING', method: 'PAYMENT_GATEWAY', latestAttemptFailed: true },
          },
        ],
        total: 1,
      },
    }),
  );
  await page.route('**/api/wallet', (route) =>
    route.fulfill({
      json: {
        availableToman,
        pendingToman,
        reservedToman,
        nextExpiryAt: availableToman ? nextExpiry : null,
        sourceBalances: [
          {
            source: 'PURCHASE',
            availableToman,
            pendingToman,
            reservedToman: 0,
            expiredToman,
          },
          {
            source: 'REFERRAL',
            availableToman: 0,
            pendingToman: 0,
            reservedToman,
            expiredToman: 0,
          },
        ],
      },
    }),
  );
  await page.route('**/api/wallet/notifications', (route) =>
    route.fulfill({
      json: {
        expiryReminder: availableToman
          ? { urgent: true, amountToman: 800, expiresAt: nextExpiry }
          : null,
      },
    }),
  );
  await page.route('**/api/referrals?page=1', (route) =>
    route.fulfill({
      json: {
        enabled: referralEnabled,
        referrerEligible: true,
        hasPriorPurchase: true,
        code: 'abcdefghijklmnopqrstuvwx',
        incoming: null,
        outgoing: {
          page: 1,
          hasMore: false,
          items: [
            {
              id: 'referral-1',
              status: 'FIRST_PURCHASE_CONFIRMED',
              rewardStatus: 'IN_REVIEW',
              claimedAt: '2026-11-23T10:30:00.000Z',
              expiresAt: '2026-12-23T10:30:00.000Z',
              firstPaidAt: '2026-11-24T10:30:00.000Z',
            },
          ],
        },
      },
    }),
  );
  await page.route('**/api/wallet/club-terms', (route) =>
    termsAvailable
      ? route.fulfill({
          json: {
            purchaseRewardEnabled: true,
            walletCheckoutEnabled: true,
            activationDelayDays: 7,
            expiryDays: 52,
          },
        })
      : route.fulfill({ status: 502, json: null }),
  );
  await page.route('**/api/wallet/ledger?page=1', (route) =>
    route.fulfill({
      json: {
        page: 1,
        hasMore: false,
        items: (hasHistory ? ['GRANT', 'CAPTURE', 'ACTIVATE', 'EXPIRE'] : []).map(
          (kind, index) => ({
            id: String(index),
            kind,
            recordedAt: '2026-11-24T10:30:00.000Z',
            movements: [
              {
                lotId: 'credit-' + index,
                source: 'PURCHASE',
                amountToman: 5_000,
                toBucket: ['PENDING', 'CAPTURED', 'AVAILABLE', 'EXPIRED'][index],
                expiresAt: null,
                originOrderId: 'unpaid-order',
                reservationOrderId: null,
              },
            ],
          }),
        ),
      },
    }),
  );
  await page.goto('/account');
  await waitForClientHydration(page);
  const tabList = page.getByRole('tablist', { name: 'بخش‌های حساب کاربری' });
  const entry = tabList.getByRole('tab', { name: 'باشگاه مشتریان', exact: true });
  await expect(tabList.getByRole('tab').nth(1)).toHaveAccessibleName('باشگاه مشتریان');
  await expect(page.getByRole('link', { name: 'معرفی دوستان', exact: true })).toHaveCount(0);
  await entry.click();
  await expect(page).toHaveURL(/\/account$/);
  await expect(entry).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('meta[name="robots"]').first()).toHaveAttribute('content', /noindex/);
  const clubPanel = page.getByRole('tabpanel', { name: 'باشگاه مشتریان' });
  await expect(clubPanel.getByRole('heading', { name: 'باشگاه مشتریان' })).toBeVisible();
  const tabBounds = (await tabList.boundingBox())!;
  const panelBounds = (await clubPanel.boundingBox())!;
  if (page.viewportSize()!.width >= 768) {
    expect(panelBounds.x + panelBounds.width).toBeLessThanOrEqual(tabBounds.x);
  } else {
    expect(panelBounds.y).toBeGreaterThanOrEqual(tabBounds.y + tabBounds.height);
  }
  const club = clubPanel.getByRole('region', { name: 'خلاصهٔ باشگاه مشتریان' });
  const balance = club.getByRole('region', { name: 'ماندهٔ اعتبار' });
  const history = club.getByRole('region', { name: 'تاریخچهٔ اعتبار', exact: true });
  await expect(balance.getByRole('heading', { name: 'در انتظار فعال‌سازی' })).toBeVisible();
  await expect(history).toBeVisible();
  const purchase = club.getByRole('region', { name: 'پاداش خرید', exact: true });
  await expect(purchase.getByText(/۵.۰۰۰ تومان/)).toBeVisible();
  await purchase.getByText('شرایط پاداش').click();
  await expect(purchase.getByText(/۵۲ روز از فعال‌سازی/)).toBeVisible();
  await expect(club.getByRole('link', { name: 'دعوت از دوستان' })).toHaveAttribute(
    'href',
    '/account/referrals',
  );
  await expect(club.getByText('۱ معرفی در انتظار بررسی')).toBeVisible();
  await expect(club.getByText(/تلاش قبلی پرداخت ناموفق بود/)).toBeVisible();
  await expect(club.locator(`time[datetime="${nextExpiry}"]`)).toHaveCount(1);
  await expect(club.getByRole('rowheader', { name: 'انقضای اعتبار' })).toHaveCount(0);
  await expect(club.getByRole('rowheader', { name: 'مصرف اعتبار' })).toBeVisible();
  await club.getByText('جزئیات مانده به تفکیک منبع').click();
  await expect(
    club.getByRole('region', { name: 'پاداش معرفی', exact: true }).getByText(/۲.۰۰۰ تومان/),
  ).toBeVisible();
  await expect(club.getByText(/۸.۰۰۰ تومان/)).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await expectNoWcagViolations(page, testInfo);

  availableToman = 0;
  pendingToman = 0;
  reservedToman = 0;
  expiredToman = 0;
  hasHistory = false;
  referralEnabled = false;
  termsAvailable = false;
  await club.getByRole('button', { name: 'به‌روزرسانی باشگاه' }).click();
  await expect(club.getByText('فعلاً اعتبار قابل مصرف ندارید.')).toBeVisible();
  await expect(balance.getByRole('heading', { name: 'در انتظار فعال‌سازی' })).toHaveCount(0);
  await expect(club.getByText('جزئیات مانده به تفکیک منبع')).toHaveCount(0);
  const settings = club.getByRole('link', { name: 'تنظیمات اعلان کیف پول' });
  await expect(settings).toHaveAttribute(
    'href',
    '/account/club/history#wallet-notifications-heading',
  );
  await expect(history).toHaveCount(0);
  await expect(club.locator(`time[datetime="${nextExpiry}"]`)).toHaveCount(0);
  await expect(club.getByText('ثبت معرفی جدید در حال حاضر غیرفعال است.')).toBeVisible();
  await expect(purchase.getByText('دریافت شرایط فعلی پاداش انجام نشد.')).toBeVisible();

  await settings.click();
  await expect(page).toHaveURL(/\/account\/club\/history#wallet-notifications-heading$/);
  await expect(page.getByRole('region', { name: 'اعلان‌های کیف پول' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'تاریخچهٔ اعتبار', exact: true })).toHaveCount(0);
  await page.getByRole('link', { name: 'بازگشت به باشگاه مشتریان' }).click();
  await expect(club).toBeVisible();

  expiredToman = 8_000;
  hasHistory = true;
  await club.getByRole('button', { name: 'به‌روزرسانی باشگاه' }).click();
  await expect(club.getByText('جزئیات مانده به تفکیک منبع')).toBeVisible();
  await expect(history).toBeVisible();
  await expect(balance.getByRole('heading', { name: 'در انتظار فعال‌سازی' })).toHaveCount(0);
  await history.getByRole('link', { name: 'مشاهدهٔ تاریخچهٔ کامل اعتبار' }).click();
  await expect(page).toHaveURL(/\/account\/club\/history$/);
  await expect(page.getByRole('tab', { name: 'باشگاه مشتریان' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(page.getByRole('rowheader', { name: /انقضای اعتبار/ })).toBeVisible();
});

test('keeps loyalty balances and referral details out of a signed-out account', async ({
  page,
}) => {
  await page.route('**/api/auth/me', (route) => route.fulfill({ status: 401, json: null }));
  let privateRequests = 0;
  await page.route(/\/api\/(wallet|referrals)(\b|\/)/, (route) => {
    privateRequests++;
    return route.fulfill({ status: 401, json: null });
  });
  for (const path of ['/account/club', '/account/club/history']) {
    const response = await page.goto(path);
    expect(await response?.text()).toMatch(/content="noindex/);
    await expect(page.getByText('برای مشاهدهٔ باشگاه وارد شوید')).toBeVisible();
    await expect(page.getByRole('table', { name: 'تاریخچهٔ اعتبار' })).toHaveCount(0);
    expect(privateRequests).toBe(0);
  }
});
