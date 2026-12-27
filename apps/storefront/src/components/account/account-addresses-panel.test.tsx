import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { AccountAddressesPanel } from '@/components/account/account-addresses-panel';

const address = {
  id: 'address-1',
  title: 'خانه',
  recipientName: 'امیرحسین حمیدیان',
  phone: '09121234567',
  province: 'تهران',
  city: 'تهران',
  addressLine: 'خیابان نمونه، پلاک ۱۲',
  postalCode: '1234567890',
  isDefault: false,
  createdAt: '2026-09-15T08:00:00.000Z',
  updatedAt: '2026-09-15T08:00:00.000Z',
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('AccountAddressesPanel', () => {
  it('uses an accessible modal instead of the browser confirmation dialog', async () => {
    const reloadAddresses = vi.fn().mockResolvedValue(undefined);
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', fetchMock);

    render(
      <AccountAddressesPanel
        addresses={[address]}
        profilePhone="09121234567"
        reloadAddresses={reloadAddresses}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'حذف' }));
    const dialog = screen.getByRole('dialog', { name: 'حذف آدرس' });
    expect(within(dialog).getByText(/آدرس «خانه» حذف شود/)).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();

    fireEvent.click(within(dialog).getByRole('button', { name: 'تأیید حذف' }));

    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith('/api/profile/addresses/address-1', {
        method: 'DELETE',
      }),
    );
    expect(reloadAddresses).toHaveBeenCalledOnce();
  });
  it('scrolls to the rendered address form when editing again or switching addresses', async () => {
    const descriptor = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollIntoView');
    const scroll = vi.fn();
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
      configurable: true,
      value: scroll,
    });

    try {
      render(
        <AccountAddressesPanel
          addresses={[address, { ...address, id: 'address-2', title: 'محل کار' }]}
          profilePhone={address.phone}
          reloadAddresses={vi.fn()}
        />,
      );

      const [first, second] = screen.getAllByRole('button', { name: 'ویرایش' });
      fireEvent.click(second);
      const form = screen.getByRole('form', { name: 'ویرایش آدرس' });
      expect(within(form).getByLabelText(/^عنوان آدرس/)).toHaveValue('محل کار');
      await waitFor(() => expect(scroll).toHaveBeenCalledTimes(1));
      expect(form).toHaveFocus();

      fireEvent.click(second);
      await waitFor(() => expect(scroll).toHaveBeenCalledTimes(2));
      fireEvent.click(first);
      expect(within(form).getByLabelText(/^عنوان آدرس/)).toHaveValue('خانه');
      await waitFor(() => expect(scroll).toHaveBeenCalledTimes(3));
      fireEvent.click(within(form).getByRole('button', { name: 'انصراف' }));
      expect(screen.queryByRole('form', { name: 'ویرایش آدرس' })).not.toBeInTheDocument();
    } finally {
      if (descriptor) Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', descriptor);
      else Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView');
    }
  });
});
