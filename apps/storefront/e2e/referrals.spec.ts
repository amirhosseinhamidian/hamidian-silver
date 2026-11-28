import { expect, test } from '@playwright/test';
import { expectNoHorizontalOverflow, waitForClientHydration } from './support/accessibility';

const invite = 'ABCDEFGHIJKLMNOPQRSTUVWX';
const ownCode = 'abcdefghijklmnopqrstuvwx';
const overview = {
  enabled: true,
  referrerEligible: false,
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
