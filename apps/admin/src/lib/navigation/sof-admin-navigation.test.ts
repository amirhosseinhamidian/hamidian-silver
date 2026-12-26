import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AdminCurrentUser } from '@/lib/auth/access-control';
import { findAdminNavigationItem, getAdminNavigation } from './admin-navigation';
import { isSofAdminNavigationEnabled } from './sof-admin-navigation';

vi.mock('server-only', () => ({}));

const reader: AdminCurrentUser = {
  id: 'reader',
  phone: '09120000000',
  roles: ['ADMIN'],
  permissions: ['orders.read'],
};
const manager: AdminCurrentUser = {
  ...reader,
  roles: ['MANAGER'],
  permissions: [
    'orders.read',
    'orders.social.write',
    'catalog.read',
    'inventory.read',
    'pricing.read',
    'finance.read',
    'settings.read',
    'settings.write',
    'cms.read',
    'users.read',
    'audit.read',
  ],
};
const visible = (user: AdminCurrentUser, enabled: boolean) =>
  getAdminNavigation(user, enabled).flatMap((group) => group.items);

describe('SOF admin navigation', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('opts into the redesign at runtime and retains the existing menu when the flag is disabled', () => {
    vi.stubEnv('HAMIDIAN_SOF_ADMIN_NAVIGATION', '');
    expect(isSofAdminNavigationEnabled()).toBe(false);
    expect(getAdminNavigation(manager, isSofAdminNavigationEnabled())).toHaveLength(7);
    vi.stubEnv('HAMIDIAN_SOF_ADMIN_NAVIGATION', 'true');
    expect(isSofAdminNavigationEnabled()).toBe(true);
    expect(getAdminNavigation(manager, isSofAdminNavigationEnabled())).toHaveLength(10);
  });

  it('covers every existing destination exactly once under the approved groups and links real routes', () => {
    const groups = getAdminNavigation(manager, true);
    expect(groups.map(({ label }) => label)).toEqual([
      'نمای کلی',
      'سفارش‌ها',
      'تأمین و ارسال',
      'کالا',
      'مالی و حسابداری',
      'باشگاه مشتریان',
      'بازاریابی و کمپین‌ها',
      'محتوا',
      'تنظیمات',
      'مدیریت سامانه',
    ]);
    expect(new Set(groups.map(({ icon }) => icon)).size).toBe(10);
    const paths = visible(manager, true).flatMap(({ href, relatedPaths }) => [
      href,
      ...(relatedPaths ?? []),
    ]);
    expect(new Set(paths).size).toBe(paths.length);
    const superseded = new Set(['supplier-payables', 'supplier-credits', 'supplier-settlements']);
    const common = visible(manager, false).filter(({ id }) => !superseded.has(id));
    expect(paths).toEqual(expect.arrayContaining(common.map(({ href }) => href)));
    for (const path of paths) {
      expect(existsSync(resolve('src/app/(dashboard)', '.' + path, 'page.tsx')), path).toBe(true);
    }
    const settings = groups.find(({ id }) => id === 'settings')?.items.map(({ id }) => id);
    expect(settings).toEqual(
      expect.arrayContaining([
        'payment-gateways',
        'finance-accounts',
        'finance-opening',
        'shipping-settings',
        'gift-finder',
      ]),
    );
    expect(visible(manager, true).map(({ id }) => id)).toEqual(
      expect.arrayContaining([
        'supplier-transfers',
        'festivals',
        'sales-campaigns',
        'marketing-campaigns',
        'club-referrals',
        'seo',
      ]),
    );
  });

  it('shows the new supplier transfers in SOF while legacy finance remains reachable', () => {
    const ids = (enabled: boolean) => visible(manager, enabled).map(({ id }) => id);
    expect(ids(false)).toEqual(
      expect.arrayContaining(['supplier-payables', 'supplier-credits', 'supplier-settlements']),
    );
    expect(ids(false)).not.toContain('supplier-transfers');
    expect(ids(false)).not.toContain('market-rates');
    expect(ids(false)).not.toContain('finance-funds');
    expect(ids(true)).not.toContain('supplier-settlements');
  });

  it('preserves permission rules and resolves the deepest link including the historical routes', () => {
    const orders = getAdminNavigation(reader, true);
    expect(visible(reader, true).map(({ id }) => id)).not.toContain('social-order-create');
    expect(findAdminNavigationItem('/reconciliations', orders)).toBeUndefined();
    expect(findAdminNavigationItem('/finance/market-rates', orders)).toBeUndefined();
    expect(findAdminNavigationItem('/finance/funds', orders)).toBeUndefined();
    expect(findAdminNavigationItem('/orders/ABC', orders)?.id).toBe('orders');
    expect(findAdminNavigationItem('/fulfillment/tracking', orders)?.id).toBe('tracking');
    expect(findAdminNavigationItem('/shipping', orders)?.id).toBe('fulfillment');
    expect(findAdminNavigationItem('/plating', orders)?.id).toBe('fulfillment');
    const enabled = getAdminNavigation(manager, true);
    expect(findAdminNavigationItem('/finance/market-rates', enabled)?.id).toBe('market-rates');
    expect(findAdminNavigationItem('/finance/funds', enabled)?.id).toBe('finance-funds');
    expect(findAdminNavigationItem('/orders/social/new', enabled)?.id).toBe('social-order-create');
    expect(findAdminNavigationItem('/reward-policies/maintenance', enabled)?.id).toBe(
      'transactions',
    );
    expect(findAdminNavigationItem('/reward-policies/referrals', enabled)?.id).toBe(
      'club-referrals',
    );
    const access = visible(
      { ...reader, permissions: ['orders.social.write', 'settings.write'] },
      true,
    );
    expect(access.map(({ id }) => id)).toEqual(['dashboard', 'social-order-create']);
  });
});
