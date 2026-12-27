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
  it('keeps order history, product links and carrier tracking on the orders route', async () => {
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
            status: 'SHIPPED',
            grandTotalToman: 3_000_000,
            trackingCode: 'POST-123',
            shippingTrackingUrl: 'https://tracking.post.ir/',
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
          {
            id: 'order-2',
            orderNumber: 'HS-1002',
            status: 'SHIPPED',
            trackingCode: '   ',
            shippingTrackingUrl: 'https://tracking.post.ir/',
            grandTotalToman: 0,
            createdAt: '2026-09-06T12:00:00.000Z',
            items: [],
          },
          {
            id: 'order-3',
            orderNumber: 'HS-1003',
            status: 'SHIPPED',
            trackingCode: 'TRACK-456',
            shippingTrackingUrl: 'javascript:void(0)',
            grandTotalToman: 0,
            createdAt: '2026-09-07T12:00:00.000Z',
            items: [],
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

    render(<AccountDashboard section="orders" />);
    const panel = await screen.findByRole('region', { name: 'سفارش‌ها' });
    expect(screen.getByRole('link', { name: 'بازگشت به حساب من' })).toHaveAttribute(
      'href',
      '/account',
    );
    expect(fetchMock).not.toHaveBeenCalledWith('/api/wallet', expect.anything());
    expect(fetchMock).not.toHaveBeenCalledWith('/api/profile/addresses', expect.anything());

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
    expect(within(panel).getByText('POST-۱۲۳')).toBeInTheDocument();
    expect(within(panel).getByRole('link', { name: 'استعلام وضعیت مرسوله' })).toHaveAttribute(
      'href',
      'https://tracking.post.ir/',
    );
    expect(within(panel).queryByText('کد رهگیری ثبت نشده است.')).not.toBeInTheDocument();
    expect(within(panel).getAllByRole('link', { name: 'مشاهده جزئیات سفارش' })[0]).toHaveAttribute(
      'href',
      '/account/orders/order-1',
    );
  });

  it.each([
    {
      summary: {
        count: 75,
        activeCount: 2,
        latestActive: { id: 'active-order', status: 'PROCESSING', paymentStatus: 'PAID' },
      },
      title: '۲ سفارش فعال',
    },
    { summary: { count: 75, activeCount: 0, latestActive: null }, title: 'تعداد سفارش‌ها ۷۵' },
    {
      summary: { count: 0, activeCount: 0, latestActive: null },
      title: 'تاکنون سفارشی نداشته‌اید',
    },
  ])('shows the corresponding order and wallet summaries', async ({ summary, title }) => {
    const responses: Record<string, unknown> = {
      '/api/auth/me': { id: 'user-1', phone: '+989121234567' },
      '/api/orders/summary': summary,
      '/api/wallet': {
        availableToman: 120_000,
        pendingToman: 0,
        reservedToman: 0,
        nextExpiryAt: null,
      },
      '/api/cart/recovery': { current: null, itemCount: 0, expiresAt: null, showReminder: false },
    };
    const fetchMock = vi.fn(async (path: string) =>
      Object.hasOwn(responses, path) ? jsonResponse(responses[path]) : jsonResponse(null, 404),
    );
    vi.stubGlobal('fetch', fetchMock);
    render(<AccountDashboard />);
    expect(await screen.findByText(title)).toBeInTheDocument();
    expect(await screen.findByText(formatTomanPrice(120_000))).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'باشگاه مشتریان' })).toHaveAttribute(
      'href',
      '/account/club',
    );
    if (summary.latestActive) {
      expect(screen.getByRole('link', { name: 'در حال آماده‌سازی' })).toHaveAttribute(
        'href',
        '/account/orders/active-order',
      );
    }
    const nav = screen.getByRole('navigation', { name: 'بخش‌های حساب کاربری' });
    expect(
      within(nav)
        .getAllByRole('link')
        .map((link) => link.getAttribute('href')),
    ).toEqual([
      '/account/orders',
      '/account/referrals',
      '/account/profile',
      '/account/addresses',
      '/wishlist',
      '/contact',
    ]);
    fireEvent.click(screen.getByRole('button', { name: 'خروج از حساب کاربری' }));
    const logoutDialog = screen.getByRole('dialog', { name: 'خروج از حساب کاربری' });
    expect(within(logoutDialog).getByRole('button', { name: 'تأیید خروج' })).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalledWith('/api/auth/logout', expect.anything());
  });

  it('requires authentication before loading account content', async () => {
    const fetchMock = vi.fn(async () => jsonResponse(null, 401));
    vi.stubGlobal('fetch', fetchMock);
    render(<AccountDashboard section="addresses" />);
    expect(await screen.findByRole('button', { name: 'ورود یا ثبت‌نام' })).toBeVisible();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith('/api/auth/me', expect.anything());
  });
});
