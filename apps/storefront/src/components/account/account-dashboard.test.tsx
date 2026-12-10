import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { AccountDashboard } from '@/components/account/account-dashboard';
import { formatTomanPrice } from '@/lib/catalog/presentation';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('AccountDashboard', () => {
  it('renders the account tabs and product thumbnails in order history', async () => {
    const responses: Record<string, unknown> = {
      '/api/auth/me': { id: 'user-1', phone: '+989121234567' },
      '/api/profile': {
        id: 'user-1',
        phone: '+989121234567',
        firstName: 'امیرحسین',
        lastName: 'حمیدیان',
        phoneVerifiedAt: '2026-09-01T00:00:00.000Z',
        createdAt: '2026-09-01T00:00:00.000Z',
        updatedAt: '2026-09-01T00:00:00.000Z',
      },
      '/api/profile/addresses': [],
      '/api/orders': {
        total: 1,
        items: [
          {
            id: 'order-1',
            orderNumber: 'HS-1001',
            status: 'DELIVERED',
            grandTotalToman: 3_000_000,
            trackingCode: 'POST-123',
            createdAt: '2026-09-05T12:00:00.000Z',
            items: [
              {
                id: 'item-1',
                quantity: 1,
                productNameSnapshot: 'انگشتر نقره مهتاب',
                productSlug: 'silver-ring',
                primaryMedia: {
                  url: 'https://media.example/ring.webp',
                  mimeType: 'image/webp',
                  altText: 'انگشتر نقره مهتاب',
                  width: 800,
                  height: 800,
                },
                fallbackSrc: null,
                variantNameSnapshot: 'مدل اصلی',
                sizeLabelSnapshot: '۷',
                platingType: null,
                lineTotalToman: 3_000_000,
              },
              {
                id: 'item-2',
                quantity: 1,
                productNameSnapshot: 'ساعت قدیمی',
                productSlug: '',
                primaryMedia: {
                  url: 'https://media.example/watch.webp',
                  mimeType: 'image/webp',
                  altText: 'ساعت قدیمی',
                  width: 800,
                  height: 800,
                },
                lineTotalToman: 1_200_000,
              },
            ],
          },
        ],
      },
      '/api/cart/recovery': { current: null, itemCount: 0, expiresAt: null, showReminder: false },
      '/api/wallet': { availableToman: 0, pendingToman: 0, reservedToman: 0, nextExpiryAt: null },
      '/api/wallet/ledger?page=1': { items: [], page: 1, hasMore: false },
      '/api/wallet/club-terms': { purchaseRewardEnabled: false, walletCheckoutEnabled: false },
      '/api/wallet/notifications': { expiryReminder: null },
      '/api/referrals?page=1': { enabled: false, outgoing: { items: [] } },
    };
    const fetchMock = vi.fn(async (path: string) =>
      Object.hasOwn(responses, path) ? jsonResponse(responses[path]) : jsonResponse(null, 404),
    );
    vi.stubGlobal('fetch', fetchMock);

    render(<AccountDashboard />);

    await screen.findByRole('tab', { name: 'سفارش‌ها ۱' });
    const tabs = screen.getAllByRole('tab');
    expect(tabs).toHaveLength(4);
    expect(tabs[1]).toHaveAccessibleName('باشگاه مشتریان');
    expect(tabs[0]).toHaveAttribute('aria-selected', 'true');
    expect(tabs[0]).toHaveAttribute('tabindex', '0');
    expect(tabs[1]).not.toHaveClass('bg-[var(--sf-color-surface)]');
    expect(tabs[1].querySelector('svg')).toBeNull();
    expect(screen.queryByRole('tab', { name: 'کیف پول' })).not.toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalledWith('/api/wallet', expect.anything());
    for (const tab of tabs) {
      expect(tab).toHaveClass('text-base', 'font-bold', 'sm:text-lg');
    }

    fireEvent.click(screen.getByRole('tab', { name: /سفارش‌ها/ }));
    const panel = screen.getByRole('tabpanel');
    expect(within(panel).getByText('انگشتر نقره مهتاب')).toBeInTheDocument();
    expect(within(panel).getByRole('img', { name: 'انگشتر نقره مهتاب' })).toHaveAttribute(
      'src',
      'https://media.example/ring.webp',
    );
    expect(within(panel).getByRole('link', { name: 'انگشتر نقره مهتاب' })).toHaveAttribute(
      'href',
      '/products/silver-ring',
    );
    expect(within(panel).getByRole('link', { name: 'مشاهده انگشتر نقره مهتاب' })).toHaveAttribute(
      'href',
      '/products/silver-ring',
    );
    const watchImage = within(panel).getByRole('img', { name: 'ساعت قدیمی' });
    expect(watchImage).toHaveAttribute('src', 'https://media.example/watch.webp');
    expect(watchImage.closest('a')).toBeNull();
    const watchName = within(panel).getByText('ساعت قدیمی');
    expect(watchName.closest('a')).toBeNull();
    expect(
      within(watchName.closest('li')!).getByText(formatTomanPrice(1_200_000)),
    ).toBeInTheDocument();
    expect(within(panel).queryByText('POST-۱۲۳')).not.toBeInTheDocument();
    expect(within(panel).queryByText('کد رهگیری ثبت نشده است.')).not.toBeInTheDocument();
    expect(within(panel).getByRole('link', { name: 'مشاهده جزئیات سفارش' })).toHaveAttribute(
      'href',
      '/account/orders/order-1',
    );

    tabs[0].focus();
    fireEvent.keyDown(tabs[0], { key: 'ArrowLeft' });
    expect(tabs[1]).toHaveFocus();
    expect(tabs[1]).toHaveAttribute('aria-selected', 'true');
    const club = screen.getByRole('tabpanel', { name: 'باشگاه مشتریان' });
    expect(within(club).getByRole('heading', { name: 'باشگاه مشتریان' })).toBeInTheDocument();
    expect(await within(club).findByText('فعلاً اعتبار قابل مصرف ندارید.')).toBeInTheDocument();

    fireEvent.keyDown(tabs[1], { key: 'End' });
    const profileTab = screen.getByRole('tab', { name: 'اطلاعات حساب' });
    expect(profileTab).toHaveFocus();
    expect(profileTab).toHaveAttribute('aria-selected', 'true');

    fireEvent.keyDown(profileTab, { key: 'Home' });
    expect(tabs[0]).toHaveFocus();
    expect(tabs[0]).toHaveAttribute('aria-selected', 'true');

    fireEvent.click(screen.getByRole('tab', { name: 'آدرس‌ها' }));
    fireEvent.click(screen.getByRole('button', { name: 'افزودن آدرس جدید' }));
    expect(screen.getByTestId('address-form-transition')).toHaveClass(
      'grid-rows-[1fr]',
      'opacity-100',
    );
    expect(screen.getByLabelText(/^عنوان آدرس/)).toHaveAttribute(
      'placeholder',
      'مثلاً خانه یا محل کار',
    );
    fireEvent.click(screen.getByRole('button', { name: 'انصراف' }));
    expect(screen.getByTestId('address-form-transition')).toHaveClass(
      'grid-rows-[0fr]',
      'opacity-0',
    );

    fireEvent.click(screen.getByRole('tab', { name: 'اطلاعات حساب' }));
    fireEvent.click(screen.getByRole('button', { name: 'خروج از حساب کاربری' }));
    const logoutDialog = screen.getByRole('dialog', { name: 'خروج از حساب کاربری' });
    expect(within(logoutDialog).getByRole('button', { name: 'تأیید خروج' })).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalledWith('/api/auth/logout', expect.anything());
    fireEvent.click(within(logoutDialog).getByRole('button', { name: 'انصراف' }));
    expect(screen.getByLabelText(/^نام\s*\*?$/)).toHaveAttribute('placeholder', 'مثلاً امیرحسین');
  });
});
