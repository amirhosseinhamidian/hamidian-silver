import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { StoreMaintenanceView } from './store-maintenance-view';

const initial = {
  mode: 'DRAIN',
  websiteOrdersPaused: false,
  newPaymentsPaused: false,
  socialOrdersPaused: false,
  message: null,
  until: '2027-01-01T10:00:00.000Z',
  revision: 4,
  openPaymentAttempts: 2,
  activeReservations: 3,
  canStopDatabase: false,
};

describe('store maintenance settings', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('shows pending work and submits the reviewed revision with the Tehran time preserved', async () => {
    const fetchMock = vi
      .fn()
      .mockImplementationOnce(() => Response.json(initial))
      .mockImplementationOnce(() => Response.json({ ...initial, revision: 5 }));
    vi.stubGlobal('fetch', fetchMock);
    render(<StoreMaintenanceView canWrite canReadAudit={false} />);
    expect(await screen.findByText(/۲ تلاش پرداخت باز · ۳ رزرو فعال/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('checkbox', { name: /توقف ثبت سفارش سوشال/ }));
    fireEvent.click(screen.getByRole('button', { name: 'ذخیرهٔ تنظیمات' }));
    await screen.findByText('تنظیمات تعمیرات ذخیره شد.');
    const payload = JSON.parse(String(fetchMock.mock.calls[1][1].body));
    expect(payload).toMatchObject({ mode: 'DRAIN', socialOrdersPaused: true, revision: 4 });
    expect(new Date(payload.until).toISOString()).toBe(initial.until);
  });

  it('lets a manager with only read access view the results without changing the controls', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Response.json(initial)),
    );
    render(<StoreMaintenanceView canWrite={false} canReadAudit={false} />);
    await waitFor(() => {
      expect(screen.getByRole('checkbox', { name: /توقف ثبت سفارش سوشال/ })).toBeDisabled();
    });
    expect(screen.queryByRole('button', { name: 'ذخیرهٔ تنظیمات' })).not.toBeInTheDocument();
  });
});
