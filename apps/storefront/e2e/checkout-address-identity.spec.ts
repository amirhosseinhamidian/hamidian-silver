import { expect, test } from '@playwright/test';

import { expectNoHorizontalOverflow, waitForClientHydration } from './support/accessibility';

test('validates a new recipient, saves only missing account names, and preserves both steps', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'Mobile Chrome', 'Covers the mobile two-step checkout.');
  await page.setViewportSize({ width: 360, height: 720 });
  await page.goto('/products/silver-ring');
  await waitForClientHydration(page);
  await page.getByRole('button', { name: 'افزودن به سبد خرید' }).click();
  await page.getByRole('link', { name: 'مشاهده سبد خرید' }).click();
  await page.getByRole('link', { name: 'ثبت سفارش' }).click();

  const authStatus = await page.evaluate(async () => {
    const headers = { 'Content-Type': 'application/json' };
    const phone = '09123456789';
    const challenge = await fetch('/api/auth/otp/request', {
      method: 'POST',
      headers,
      body: JSON.stringify({ phone }),
    });
    if (!challenge.ok) return challenge.status;
    return (
      await fetch('/api/auth/otp/verify', {
        method: 'POST',
        headers,
        body: JSON.stringify({ phone, code: '12345' }),
      })
    ).status;
  });
  expect(authStatus).toBe(200);

  const submissions: unknown[] = [];
  let profile = { phone: '+989123456789', firstName: '', lastName: '' };
  await page.route('**/api/profile', async (route) => {
    if (route.request().method() === 'PATCH') {
      const body = route.request().postDataJSON() as { firstName: string; lastName: string };
      submissions.push(body);
      profile = { phone: profile.phone, firstName: body.firstName, lastName: body.lastName };
    }
    await route.fulfill({ json: profile });
  });
  await page.route('**/api/profile/addresses', (route) => route.fulfill({ json: [] }));
  await page.reload();
  await expect(page.getByRole('heading', { name: 'اطلاعات ارسال' })).toBeVisible();
  const continueButton = page.getByRole('button', { name: 'ادامه و پرداخت' });
  await expect(continueButton).toBeEnabled();
  await continueButton.click();
  await expect(page.getByRole('heading', { name: 'اطلاعات ارسال' })).toBeVisible();
  expect(submissions).toEqual([]);

  const self = page.getByRole('checkbox', { name: 'دریافت‌کننده خودم هستم' });
  await expect(self).toBeChecked();
  await expect(page.getByRole('textbox', { name: 'نام گیرنده', exact: false })).toHaveCount(0);
  await self.uncheck();
  await page.getByLabel('نام صاحب حساب', { exact: false }).fill('صاحب');
  await page.getByLabel('نام خانوادگی صاحب حساب', { exact: false }).fill('حساب');
  await page.getByLabel(/^نام گیرنده/).fill('گیرنده');
  await page.getByLabel('نام خانوادگی گیرنده', { exact: false }).fill('آزمایشی');
  await page.getByLabel('شماره همراه گیرنده', { exact: false }).fill('09123456788');
  await page.getByRole('combobox', { name: /استان/ }).click();
  await page.getByRole('option', { name: 'تهران', exact: true }).click();
  await page.getByRole('combobox', { name: /شهر/ }).click();
  await page.getByRole('option', { name: 'تهران', exact: true }).click();
  await page.getByLabel('کد پستی ۱۰ رقمی', { exact: false }).fill('1234567890');
  await page.getByLabel('نشانی کامل', { exact: false }).fill('خیابان آزمایشی پلاک یک');
  await page.getByRole('checkbox', { name: 'این آدرس در حساب کاربری من ذخیره شود' }).uncheck();
  await continueButton.click();
  await expect(page.getByRole('heading', { name: 'پرداخت', exact: true })).toBeVisible();
  expect(submissions).toEqual([{ firstName: 'صاحب', lastName: 'حساب', completeMissingName: true }]);
  await page.getByRole('radio', { name: /پرداخت کارت‌به‌کارت/ }).check();
  await expectNoHorizontalOverflow(page);
  await page.getByRole('button', { name: 'بازگشت به اطلاعات ارسال' }).click();
  await expect(page.getByLabel('نام خانوادگی گیرنده', { exact: false })).toHaveValue('آزمایشی');
  await expect(page.getByLabel('نام خانوادگی صاحب حساب', { exact: false })).toHaveAttribute(
    'readonly',
    '',
  );
  await continueButton.click();
  await expect(page.getByRole('radio', { name: /پرداخت کارت‌به‌کارت/ })).toBeChecked();
  await expect(page.getByRole('navigation', { name: 'ناوبری پایین فروشگاه' })).toHaveCount(0);
  expect(submissions).toHaveLength(1);
});
