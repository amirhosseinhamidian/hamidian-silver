import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { SocialOrderForm } from './social-order-form';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it('preselects a business date, leaves postal code optional and reports the fields that block submission', async () => {
  const fetch = vi.fn().mockResolvedValue(Response.json({ suppliers: [], carriers: [] }));
  vi.stubGlobal('fetch', fetch);
  const { container } = render(
    <SocialOrderForm
      canConfirm={false}
      canSelectAccount={false}
      canCreateAccount={false}
      canCreateSupplier={false}
    />,
  );
  const submit = screen.getByRole('button', { name: 'ثبت سفارش' });
  await waitFor(() => expect(submit).toBeEnabled());
  expect(container.querySelector<HTMLInputElement>('input[name="socialOrderDate"]')?.value).toMatch(
    /^\d{4}-\d{2}-\d{2}$/,
  );
  expect(screen.getByRole('combobox', { name: /^شهر/ })).toBeDisabled();
  const postalCode = screen.getByRole('textbox', { name: /کد پستی/ });
  expect(postalCode).not.toBeRequired();
  expect(screen.getByRole('checkbox', { name: /ارسال پیامک تراکنشی/ })).toBeChecked();

  fireEvent.click(submit);

  expect(await screen.findByText('شمارهٔ همراه مشتری معتبر نیست.')).toBeVisible();
  expect(screen.getByRole('textbox', { name: /شمارهٔ همراه مشتری/ })).toHaveAttribute(
    'aria-invalid',
    'true',
  );
  expect(screen.getByRole('combobox', { name: /^استان/ })).toHaveAttribute('aria-invalid', 'true');
  expect(postalCode).not.toHaveAttribute('aria-invalid', 'true');
  expect(fetch).toHaveBeenCalledTimes(1);
});
