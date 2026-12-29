import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { SocialOrderForm } from './social-order-form';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it('preselects the order time, requires receipt data, and leaves the tracking reference and postal code optional', async () => {
  const fetch = vi.fn((path: string) =>
    Promise.resolve(
      Response.json(path.startsWith('/api/finance/') ? [] : { suppliers: [], carriers: [] }),
    ),
  );
  vi.stubGlobal('fetch', fetch);
  const { container } = render(
    <SocialOrderForm
      canConfirm
      canSelectAccount
      canCreateAccount={false}
      canCreateSupplier={false}
    />,
  );
  const submit = screen.getByRole('button', { name: 'ثبت سفارش' });
  await waitFor(() => expect(submit).toBeEnabled());
  expect(container.querySelector<HTMLInputElement>('input[name="socialOrderDate"]')?.value).toMatch(
    /^\d{4}\/\d{2}\/\d{2} \d{2}:\d{2}$/,
  );
  expect(screen.getByRole('combobox', { name: /^شهر/ })).toBeDisabled();
  const postalCode = screen.getByRole('textbox', { name: /کد پستی/ });
  expect(postalCode).not.toBeRequired();
  expect(screen.getByRole('checkbox', { name: /فعال بودن پیامک مراحل بعدی/ })).toBeChecked();
  expect(screen.getByRole('textbox', { name: /مرجع گردش بانکی/ })).not.toBeRequired();
  expect(screen.getByRole('textbox', { name: /مبلغ دریافتی/ })).toBeRequired();

  fireEvent.click(submit);

  expect(await screen.findByText('شمارهٔ همراه مشتری معتبر نیست.')).toBeVisible();
  expect(screen.getByRole('textbox', { name: /شمارهٔ همراه مشتری/ })).toHaveAttribute(
    'aria-invalid',
    'true',
  );
  expect(screen.getByRole('combobox', { name: /^استان/ })).toHaveAttribute('aria-invalid', 'true');
  expect(await screen.findByText('حساب مقصد را انتخاب کنید.')).toBeVisible();
  expect(await screen.findByText('تصویر رسید را بارگذاری کنید.')).toBeVisible();
  expect(postalCode).not.toHaveAttribute('aria-invalid', 'true');
  expect(fetch).toHaveBeenCalledTimes(2);
});
