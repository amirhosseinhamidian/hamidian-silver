import { expect, test } from '@playwright/test';
import { expectNoHorizontalOverflow, waitForClientHydration } from './support/accessibility';

const invite = 'AB7X9K2M';
const ownCode = 'R4KP6X3T';
const overview = {
  enabled: true,
  referrerEligible: false,
  hasPriorPurchase: false,
  code: null,
  attributionDays: 30,
  incoming: null,
  outgoing: { items: [], page: 1, hasMore: false },
};
const recordedReferral = {
  id: 'sample-claim',
  status: 'PENDING',
  claimedAt: '2026-11-24T11:00:00.000Z',
  expiresAt: '2026-12-24T11:00:00.000Z',
  firstPaidAt: null,
  firstOrderId: null,
};

test('captures the referral on the storefront home page and keeps the clean canonical', async ({
  page,
}) => {
  const referral = page.waitForRequest(
    (request) =>
      new URL(request.url()).pathname === '/api/referrals/link' && request.method() === 'POST',
  );
  await page.route('**/api/referrals/link', (route) =>
    route.fulfill({ json: { status: 'pending' } }),
  );

  const response = await page.goto(`/?ref=${invite}&utm_source=invite#home`);
  expect(response?.status()).toBe(200);
  expect((await referral).postDataJSON()).toEqual({ code: invite });
  await expect(page).toHaveURL(/\/\?utm_source=invite#home$/);
  const canonical = page.locator('link[rel="canonical"]');
  await expect
    .poll(async () => {
      const href = await canonical.getAttribute('href');
      return href ? new URL(href).href : null;
    })
    .toBe(new URL('/', page.url()).href);
  await expect(page.locator('meta[name="robots"]').first()).toHaveAttribute(
    'content',
    /noindex,\s*follow/,
  );
});

test('automatically registers an eligible link and hides the manual field', async ({ page }) => {
  let registered = false;
  await page.route('**/api/referrals?page=*', (route) =>
    route.fulfill({ json: { ...overview, incoming: registered ? recordedReferral : null } }),
  );
  await page.route('**/api/referrals/link', (route) => {
    expect(route.request().postDataJSON()).toEqual({ code: invite });
    registered = true;
    return route.fulfill({ json: { status: 'registered' } });
  });

  await page.goto(`/account/referrals#code=${invite}`);
  await waitForClientHydration(page);
  await expect(page.locator('meta[name="robots"]').first()).toHaveAttribute('content', /noindex/);
  await expect(page.getByText('در انتظار اولین پرداخت قطعی')).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'کد دوست' })).toHaveCount(0);
  await expect(page).toHaveURL(/\/account\/referrals$/);
  await expectNoHorizontalOverflow(page);
});

test('issues the account code automatically and offers manual registration after rejecting a link', async ({
  page,
}) => {
  await page.route('**/api/referrals?page=*', (route) =>
    route.fulfill({ json: { ...overview, referrerEligible: true } }),
  );
  await page.route('**/api/referrals/code', (route) => {
    expect(route.request().method()).toBe('POST');
    return route.fulfill({ json: { code: ownCode } });
  });
  await page.route('**/api/referrals/link', (route) =>
    route.fulfill({ json: { status: 'invalid', message: 'این کد معرفی معتبر نیست.' } }),
  );
  await page.route('**/api/referrals/claim', (route) => {
    expect(route.request().postDataJSON()).toEqual({ code: invite });
    return route.fulfill({ json: recordedReferral });
  });

  await page.goto('/account/referrals#code=invalid');
  await expect(page.getByRole('textbox', { name: 'کد اختصاصی' })).toHaveValue(ownCode);
  await expect(page.getByText('این کد معرفی معتبر نیست.')).toBeVisible();
  const field = page.getByRole('textbox', { name: 'کد دوست' });
  await expect(field).toHaveValue('');
  await field.fill(invite);
  await page.getByRole('button', { name: 'ثبت کد معرفی', exact: true }).click();
  await expect(page.getByText('کد معرفی ثبت شد.')).toBeVisible();
  await expect(field).toHaveCount(0);
});

test('retains a pending link without displaying a competing manual field', async ({ page }) => {
  await page.route('**/api/referrals?page=*', (route) => route.fulfill({ json: overview }));
  await page.route('**/api/referrals/link', (route) =>
    route.fulfill({ json: { status: 'pending' } }),
  );

  await page.goto(`/account/referrals#code=${invite}`);
  await expect(page.getByRole('button', { name: 'تلاش دوباره برای ثبت لینک' })).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'کد دوست' })).toHaveCount(0);
});

test('keeps the invitation actions and hides manual entry after the first payment', async ({
  page,
}) => {
  await page.route('**/api/referrals?page=*', (route) =>
    route.fulfill({
      json: { ...overview, code: ownCode, referrerEligible: true, hasPriorPurchase: true },
    }),
  );
  await page.route('**/api/referrals/link', (route) => route.fulfill({ json: { status: 'none' } }));

  await page.goto('/account/referrals');
  await expect(page.getByRole('textbox', { name: 'کد اختصاصی' })).toHaveValue(ownCode);
  await expect(page.getByText(/مهلت ثبت کد با تأیید اولین پرداخت/)).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'کد دوست' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'اسکن QR دعوت' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'کپی کد معرفی' })).toBeVisible();
});

test('shows a failed manual claim in red and removes the form if payment was confirmed meanwhile', async ({
  page,
}) => {
  await page.route('**/api/referrals?page=*', (route) => route.fulfill({ json: overview }));
  await page.route('**/api/referrals/link', (route) => route.fulfill({ json: { status: 'none' } }));
  await page.route('**/api/referrals/claim', (route) =>
    route.fulfill({ status: 409, json: { error: { code: 'REFERRAL_FIRST_PURCHASE_EXISTS' } } }),
  );

  await page.goto('/account/referrals');
  await page.getByRole('textbox', { name: 'کد دوست' }).fill(invite);
  await page.getByRole('button', { name: 'ثبت کد معرفی', exact: true }).click();
  const alert = page.getByRole('alert').filter({ hasText: /مهلت ثبت کد/ });
  await expect(alert).toBeVisible();
  await expect(alert).toHaveClass(/text-red-800/);
  await expect(page.getByRole('textbox', { name: 'کد دوست' })).toHaveCount(0);
});

test('prepares the complete invitation for sharing and manual copy', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'share', { configurable: true, value: undefined });
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: () => Promise.reject(new Error('clipboard unavailable')) },
    });
  });
  await page.route('**/api/referrals?page=*', (route) =>
    route.fulfill({ json: { ...overview, code: ownCode, referrerEligible: true } }),
  );
  await page.route('**/api/referrals/link', (route) => route.fulfill({ json: { status: 'none' } }));

  await page.goto('/account/referrals');
  await page.getByRole('button', { name: 'اشتراک‌گذاری دعوت' }).click();
  const dialog = page.getByRole('dialog', { name: 'متن دعوت و QR' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('alert').filter({ hasText: 'کپی خودکار انجام نشد' })).toBeVisible();
  await expect(dialog.getByRole('textbox', { name: 'متن آمادهٔ دعوت' })).toHaveValue(
    new RegExp(`/\\?ref=${ownCode}$`),
  );
  await expect(dialog.getByRole('button', { name: 'اشتراک‌گذاری دعوت' })).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'کپی متن کامل' })).toBeVisible();
  await dialog.getByRole('button', { name: 'بستن' }).click();
  await expect(dialog).toHaveCount(0);
  await expectNoHorizontalOverflow(page);
});

test('shares the full invitation through the device menu from the QR dialog', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'canShare', { configurable: true, value: () => true });
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      value: async ({ text }: ShareData) => {
        document.documentElement.dataset.sharedInvite = text;
      },
    });
  });
  await page.route('**/api/referrals?page=*', (route) =>
    route.fulfill({ json: { ...overview, code: ownCode, referrerEligible: true } }),
  );
  await page.route('**/api/referrals/link', (route) => route.fulfill({ json: { status: 'none' } }));

  await page.goto('/account/referrals');
  await page.getByRole('button', { name: 'متن دعوت و QR' }).click();
  const dialog = page.getByRole('dialog', { name: 'متن دعوت و QR' });
  const inviteText = await dialog.getByRole('textbox', { name: 'متن آمادهٔ دعوت' }).inputValue();
  await dialog.getByRole('button', { name: 'اشتراک‌گذاری دعوت' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-shared-invite', inviteText);
});

test('asks for the camera only on click and stops a stream that arrives after closing', async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: () =>
          new Promise((resolve) => {
            document.documentElement.dataset.cameraRequested = 'true';
            window.addEventListener(
              'test-camera-ready',
              () =>
                resolve({
                  getTracks: () => [
                    {
                      stop: () => {
                        document.documentElement.dataset.cameraReleased = 'true';
                      },
                    },
                  ],
                }),
              { once: true },
            );
          }),
      },
    });
  });
  await page.route('**/api/referrals?page=*', (route) => route.fulfill({ json: overview }));
  await page.route('**/api/referrals/link', (route) => route.fulfill({ json: { status: 'none' } }));

  const documentResponse = await page.goto('/account/referrals');
  expect(documentResponse?.headers()['permissions-policy']).toContain('camera=(self)');
  const unrelated = await page.request.get('/account');
  expect(unrelated.headers()['permissions-policy']).toContain('camera=()');
  const root = page.locator('html');
  const scan = page.getByRole('button', { name: 'اسکن QR دعوت' });
  await expect(scan).toBeVisible();
  await expect(root).not.toHaveAttribute('data-camera-requested');
  await scan.click();
  await expect(root).toHaveAttribute('data-camera-requested', 'true');
  await page.getByRole('button', { name: 'بستن دوربین' }).click();
  await page.evaluate(() => window.dispatchEvent(new Event('test-camera-ready')));
  await expect(root).toHaveAttribute('data-camera-released', 'true');
  await expect(page.getByRole('textbox', { name: 'کد دوست' })).toBeVisible();
});
