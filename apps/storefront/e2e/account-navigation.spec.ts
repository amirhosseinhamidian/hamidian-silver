import { expect, test } from '@playwright/test';

import { expectNoHorizontalOverflow, waitForClientHydration } from './support/accessibility';

test('fills a mocked SMS credential and navigates independent account pages on mobile', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'Mobile Chrome', 'Covers the mobile account navigation.');
  page.setDefaultTimeout(15_000);
  await page.route('**/api/wallet', (route) =>
    route.fulfill({
      json: { availableToman: 20_000, pendingToman: 0, reservedToman: 0, nextExpiryAt: null },
    }),
  );
  await page.setViewportSize({ width: 360, height: 720 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript(() => {
    Object.defineProperty(window, 'OTPCredential', { value: class {} });
    Object.defineProperty(navigator.credentials, 'get', {
      value: async (options: { otp?: { transport?: string[] } }) =>
        options.otp?.transport?.includes('sms') ? { code: '۱۲٣۴۵' } : null,
    });
  });
  await page.goto('/account');
  await waitForClientHydration(page);
  await page.getByRole('main').getByRole('button', { name: 'ورود یا ثبت‌نام' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('شماره تلفن همراه').fill('09123456789');
  await dialog.getByRole('button', { name: 'ارسال کد تأیید' }).click();
  await expect(dialog.getByLabel('رقم ۵ از ۵')).toHaveValue('۵');
  await expect(dialog.getByRole('heading', { name: 'تأیید شماره همراه' })).toBeVisible();
  await dialog.getByRole('button', { name: 'تأیید و ورود' }).click();
  await expect(dialog).toBeHidden();

  const nav = page.getByRole('navigation', { name: 'بخش‌های حساب کاربری' });
  const bottomNav = page.getByRole('navigation', { name: 'ناوبری پایین فروشگاه' });
  await expect(nav.getByRole('link')).toHaveCount(6);
  await expect(bottomNav.getByRole('link', { name: 'حساب من' })).toHaveAttribute(
    'aria-current',
    'page',
  );
  await expect(page.getByText('۱ سفارش فعال')).toBeVisible();
  await expect(page.getByText('اعتبار قابل مصرف')).toBeVisible();
  await expectNoHorizontalOverflow(page);

  await nav.getByRole('link', { name: 'سفارش‌ها' }).click();
  await expect(page).toHaveURL(/\/account\/orders$/);
  await expect(page.getByRole('link', { name: 'مشاهده جزئیات سفارش' })).toBeVisible();
  await expect(page.getByText('کد رهگیری ثبت نشده است.')).toHaveCount(0);
  await page.goBack();
  await expect(page).toHaveURL(/\/account$/);

  await nav.getByRole('link', { name: 'آدرس‌ها' }).click();
  await expect(page).toHaveURL(/\/account\/addresses$/);
  const edit = page.getByRole('button', { name: 'ویرایش', exact: true });
  const form = page.getByRole('form', { name: 'ویرایش آدرس' });
  await edit.click();
  await expect(form.getByLabel(/^عنوان آدرس/)).toHaveValue('خانه');
  await expect(form).toBeFocused();
  let top = (await form.boundingBox())!.y;
  expect(top).toBeGreaterThan(55);
  expect(top).toBeLessThan(250);
  await edit.click();
  await expect(form).toBeFocused();
  top = (await form.boundingBox())!.y;
  expect(top).toBeGreaterThan(55);
  expect(top).toBeLessThan(250);
  await form.getByRole('button', { name: 'انصراف' }).scrollIntoViewIfNeeded();
  await form.getByRole('button', { name: 'انصراف' }).click();
  await expect(form).toBeHidden();
  await page.getByRole('link', { name: 'بازگشت به حساب من' }).click();
  await expect(page).toHaveURL(/\/account$/);

  await page.getByRole('link', { name: 'ویرایش پروفایل' }).click();
  await expect(page).toHaveURL(/\/account\/profile$/);
  await expect(page.getByLabel('شماره همراه', { exact: false })).toBeDisabled();
});
