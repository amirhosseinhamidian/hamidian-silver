import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { AdminShell } from '@/components/layout/admin-shell';
import type { AdminCurrentUser } from '@/lib/auth/access-control';
import { getAdminNavigation } from '@/lib/navigation/admin-navigation';

const navigationMocks = vi.hoisted(() => ({
  pathname: '/products',
  replace: vi.fn(),
  refresh: vi.fn(),
}));

vi.mock('next/navigation', () => ({
  usePathname: () => navigationMocks.pathname,
  useRouter: () => ({
    replace: navigationMocks.replace,
    refresh: navigationMocks.refresh,
  }),
}));

const account = {
  phone: '09121234567',
  roleLabel: 'ادمین عملیات',
  initials: 'اد',
};

const user: AdminCurrentUser = {
  id: 'admin-1',
  phone: '09121234567',
  roles: ['ADMIN'],
  permissions: ['orders.read', 'catalog.read', 'inventory.read'],
};

function renderShell(currentUser = user, sofNavigation = false) {
  return render(
    <AdminShell
      account={account}
      navigation={getAdminNavigation(currentUser, sofNavigation)}
      sofNavigation={sofNavigation}
      profile={{ firstName: 'ادمین', lastName: 'حمیدیان' }}
    >
      <main>محتوای صفحه</main>
    </AdminShell>,
  );
}

describe('AdminShell', () => {
  afterEach(() => {
    navigationMocks.pathname = '/products';
    navigationMocks.replace.mockReset();
    navigationMocks.refresh.mockReset();
    vi.unstubAllGlobals();
  });

  it('renders desktop, mobile and breadcrumb navigation with the active section', () => {
    renderShell();

    expect(screen.getByRole('link', { name: 'پرش به محتوای اصلی' })).toHaveAttribute(
      'href',
      '#admin-main-content',
    );
    expect(document.getElementById('admin-main-content')).toHaveAttribute('tabindex', '-1');
    expect(screen.getByTestId('desktop-admin-sidebar')).toHaveClass(
      'hidden',
      'lg:flex',
      'bg-slate-950',
    );
    expect(screen.getByTestId('desktop-admin-sidebar')).toHaveClass('right-0');
    expect(screen.getByTestId('desktop-admin-sidebar').parentElement).toHaveClass('lg:pr-72');
    expect(screen.getByTestId('mobile-admin-navigation')).toHaveClass('lg:hidden');
    expect(screen.getByRole('navigation', { name: 'مسیر صفحه' })).toHaveTextContent('محصولات');
    expect(screen.getAllByRole('link', { name: 'محصولات' })).toHaveLength(1);
    expect(screen.getByRole('link', { name: 'محصولات' })).toHaveAttribute('aria-current', 'page');
  });

  it('opens and closes the mobile drawer without exposing unauthorized modules', async () => {
    renderShell();

    fireEvent.click(screen.getByRole('button', { name: 'بازکردن منوی مدیریت' }));
    expect(await screen.findByRole('dialog', { name: 'منوی مدیریت' })).toHaveClass('right-0');
    expect(screen.queryByRole('link', { name: 'پرداخت و مالی' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'بستن منوی مدیریت' }));
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'منوی مدیریت' })).not.toBeInTheDocument(),
    );
  });

  it('returns focus to the mobile opener and activates the most specific SOF destination', async () => {
    navigationMocks.pathname = '/fulfillment/tracking';
    renderShell(user, true);
    const desktop = within(screen.getByTestId('desktop-admin-sidebar'));
    expect(desktop.getByRole('link', { name: 'پیگیری مرسولات' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(desktop.getByRole('link', { name: 'تکمیل سفارش‌ها' })).not.toHaveAttribute(
      'aria-current',
    );
    const opener = screen.getByRole('button', { name: 'نمایش همه بخش‌های مدیریت' });
    fireEvent.click(opener);
    const menu = await screen.findByRole('dialog', { name: 'منوی مدیریت' });
    expect(menu).toHaveAttribute('data-sof-mobile-menu', 'true');
    fireEvent.keyDown(menu, { key: 'Escape' });
    await waitFor(() => expect(opener).toHaveFocus());
  });

  it('expands the active club group and allows opening another navigation group', () => {
    navigationMocks.pathname = '/customer-club';
    renderShell({ ...user, permissions: [...user.permissions, 'finance.read'] });
    const nav = within(screen.getByTestId('desktop-admin-sidebar'));
    const activeLink = nav.getByRole('link', { name: 'داشبورد باشگاه' });
    expect(activeLink).toHaveAttribute('aria-current', 'page');
    expect(activeLink.closest('details')).toHaveAttribute('open');
    const commerce = nav.getByText('فروش و کالا', { exact: true }).closest('summary');
    expect(commerce?.closest('details')).not.toHaveAttribute('open');
    if (!commerce) throw new Error('Missing navigation group');
    fireEvent.click(commerce);
    expect(commerce.closest('details')).toHaveAttribute('open');
  });

  it('requires confirmation before logging out through the BFF', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', fetchMock);
    renderShell();

    fireEvent.click(screen.getByRole('button', { name: 'بازکردن منوی مدیریت' }));
    fireEvent.click(await screen.findByRole('button', { name: 'خروج از حساب' }));

    const dialog = await screen.findByRole('dialog', { name: 'خروج از حساب کاربری' });
    expect(fetchMock).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'تأیید خروج' }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith('/api/auth/logout', { method: 'POST' });
      expect(navigationMocks.replace).toHaveBeenCalledWith('/login');
      expect(navigationMocks.refresh).toHaveBeenCalledOnce();
    });
  });
});
