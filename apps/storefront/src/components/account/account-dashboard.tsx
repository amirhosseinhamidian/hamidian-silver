'use client';

import type { components } from '@hamidian/contracts';
import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import {
  FiArrowRight,
  FiChevronLeft,
  FiEdit2,
  FiGift,
  FiHeart,
  FiHelpCircle,
  FiMapPin,
  FiPackage,
  FiUser,
  FiUsers,
} from 'react-icons/fi';

import { AccountAddressesPanel } from '@/components/account/account-addresses-panel';
import { AccountClub } from '@/components/account/account-club';
import { orderStatusLabel } from '@/components/account/account-order-presentation';
import { AccountOrdersPanel } from '@/components/account/account-orders-panel';
import { AccountProfilePanel } from '@/components/account/account-profile-panel';
import { AccountSignOut } from '@/components/account/account-sign-out';
import type {
  CustomerAddress,
  CustomerOrderList,
  CustomerProfile,
} from '@/components/account/account-types';
import { toPersianDigits } from '@/components/account/account-types';
import { useClubResource } from '@/components/account/use-club-resource';
import { CartRecoveryPanel } from '@/components/cart/cart-recovery-panel';
import { Button, ButtonLink } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { Skeleton } from '@/components/ui/skeleton';
import { useWalletBalance } from '@/components/wallet/use-wallet-balance';
import { clubPath } from '@/lib/account/club-paths';
import { openAuthModal } from '@/lib/auth/events';
import { formatTomanPrice } from '@/lib/catalog/presentation';

const sections = [
  { href: '/account/orders', label: 'سفارش‌ها', Icon: FiPackage },
  { href: '/account/referrals', label: 'معرفی دوستان', Icon: FiUsers },
  { href: '/account/profile', label: 'اطلاعات شخصی', Icon: FiUser },
  { href: '/account/addresses', label: 'آدرس‌ها', Icon: FiMapPin },
  { href: '/wishlist', label: 'علاقه‌مندی‌ها', Icon: FiHeart },
  { href: '/contact', label: 'پشتیبانی', Icon: FiHelpCircle },
];

type OrderSummary = components['schemas']['CustomerOrderCountDto'];
type AccountSection = 'overview' | 'orders' | 'addresses' | 'profile' | 'club';

export type AccountDashboardProps = Readonly<{
  section?: AccountSection;
  clubView?: 'overview' | 'history';
}>;

function AccountRequestState({
  state,
  onRetry,
}: {
  state: 'loading' | 'anonymous' | 'error';
  onRetry: () => void;
}) {
  if (state === 'loading') {
    return <Skeleton aria-label="در حال دریافت حساب" className="h-52" />;
  }
  if (state === 'anonymous') {
    return (
      <EmptyState
        title="برای مشاهده حساب وارد شوید"
        action={<Button onClick={openAuthModal}>ورود یا ثبت‌نام</Button>}
      />
    );
  }
  return (
    <EmptyState
      title="خطا در دریافت اطلاعات حساب"
      action={<Button onClick={onRetry}>تلاش دوباره</Button>}
    />
  );
}

function OrderOverview() {
  const [revision, setRevision] = useState(0);
  const orders = useClubResource<OrderSummary>('/api/orders/summary', revision);
  const summary = orders.status === 'ready' ? orders.data : null;
  const active = summary?.latestActive;

  return (
    <section className="min-w-0 space-y-3 border border-[var(--sf-color-border)] bg-[var(--sf-color-surface)] p-3 sm:p-5">
      <Link
        href="/account/orders"
        className="flex min-h-11 items-center gap-2 text-sm font-semibold sm:text-base"
      >
        <FiPackage aria-hidden="true" className="shrink-0" />
        سفارش‌ها
      </Link>
      {orders.status === 'loading' && (
        <Skeleton aria-label="در حال دریافت سفارش‌ها" className="h-8" />
      )}
      {orders.status === 'error' && (
        <Button size="sm" variant="text" onClick={() => setRevision((value) => value + 1)}>
          تلاش دوباره
        </Button>
      )}
      {summary && (
        <div className="space-y-2 text-sm">
          {summary.activeCount > 0 ? (
            <p className="font-bold">{toPersianDigits(summary.activeCount)} سفارش فعال</p>
          ) : (
            <p>
              {summary.count
                ? `تعداد سفارش‌ها ${toPersianDigits(summary.count)}`
                : 'تاکنون سفارشی نداشته‌اید'}
            </p>
          )}
          {active && (
            <Link
              href={`/account/orders/${active.id}`}
              className="inline-flex min-h-11 items-center underline underline-offset-4"
            >
              {active.paymentStatus === 'AWAITING_REVIEW'
                ? 'در انتظار بررسی رسید'
                : orderStatusLabel(active.status)}
            </Link>
          )}
        </div>
      )}
    </section>
  );
}

function AccountOverview() {
  const wallet = useWalletBalance();
  return (
    <div className="max-w-3xl space-y-6">
      <CartRecoveryPanel />
      <ButtonLink href="/account/profile" variant="outline" size="sm">
        <FiEdit2 aria-hidden="true" /> ویرایش پروفایل
      </ButtonLink>
      <div className="grid grid-cols-2 gap-3 sm:gap-5">
        <section className="min-w-0 space-y-3 border border-[var(--sf-color-border)] bg-[var(--sf-color-surface)] p-3 sm:p-5">
          <Link
            href={clubPath}
            className="flex min-h-11 items-center gap-2 text-sm font-semibold sm:text-base"
          >
            <FiGift aria-hidden="true" className="shrink-0" />
            باشگاه مشتریان
          </Link>
          {wallet.state.status === 'loading' && (
            <Skeleton aria-label="در حال دریافت اعتبار" className="h-8" />
          )}
          {wallet.state.status === 'error' && (
            <Button size="sm" variant="text" onClick={wallet.refresh}>
              تلاش دوباره
            </Button>
          )}
          {wallet.state.status === 'ready' && (
            <div className="space-y-1">
              <p className="text-xs text-[var(--sf-color-muted)]">اعتبار قابل مصرف</p>
              <p className="break-words text-sm font-bold sm:text-base">
                {formatTomanPrice(wallet.state.balance.availableToman)}
              </p>
            </div>
          )}
        </section>
        <OrderOverview />
      </div>
      <nav
        aria-label="بخش‌های حساب کاربری"
        className="divide-y divide-[var(--sf-color-border)] border-y border-[var(--sf-color-border)]"
      >
        {sections.map(({ href, label, Icon }) => (
          <Link
            key={href}
            href={href}
            className="flex min-h-12 items-center gap-3 px-2 text-sm font-medium hover:bg-[var(--sf-color-surface)]"
          >
            <Icon aria-hidden="true" size={18} />
            <span className="flex-1">{label}</span>
            <FiChevronLeft aria-hidden="true" size={18} className="text-[var(--sf-color-muted)]" />
          </Link>
        ))}
      </nav>
      <AccountSignOut />
    </div>
  );
}

function AccountResource<Value>({
  path,
  render,
}: {
  path: string;
  render: (value: Value) => ReactNode;
}) {
  const [revision, setRevision] = useState(0);
  const resource = useClubResource<Value>(path, revision);
  return resource.status === 'ready' ? (
    render(resource.data)
  ) : (
    <AccountRequestState
      state={resource.status}
      onRetry={() => setRevision((value) => value + 1)}
    />
  );
}

function AccountAddresses({
  initialAddresses,
  profile,
}: {
  initialAddresses: CustomerAddress[];
  profile: CustomerProfile;
}) {
  const [addresses, setAddresses] = useState(initialAddresses);

  async function reloadAddresses() {
    const response = await fetch('/api/profile/addresses', { cache: 'no-store' });
    if (!response.ok) throw new Error('دریافت آدرس‌ها انجام نشد.');
    setAddresses((await response.json()) as CustomerAddress[]);
  }

  return (
    <AccountAddressesPanel
      addresses={addresses}
      profilePhone={profile.phone}
      profile={profile}
      reloadAddresses={reloadAddresses}
    />
  );
}

export function AccountDashboard({
  section = 'overview',
  clubView = 'overview',
}: AccountDashboardProps) {
  const [revision, setRevision] = useState(0);
  const session = useClubResource<Pick<CustomerProfile, 'phone'>>('/api/auth/me', revision);
  if (session.status !== 'ready') {
    return (
      <AccountRequestState
        state={session.status}
        onRetry={() => setRevision((value) => value + 1)}
      />
    );
  }
  if (section === 'overview') return <AccountOverview />;

  return (
    <div className="max-w-5xl">
      <ButtonLink href="/account" size="sm" variant="text" className="mb-5">
        <FiArrowRight aria-hidden="true" /> بازگشت به حساب من
      </ButtonLink>
      {section === 'club' && <AccountClub view={clubView} />}
      {section === 'orders' && (
        <AccountResource<CustomerOrderList>
          path="/api/orders"
          render={(orders) => <AccountOrdersPanel orders={orders.items} />}
        />
      )}
      {section === 'profile' && (
        <AccountResource<CustomerProfile>
          path="/api/profile"
          render={(profile) => <AccountProfilePanel profile={profile} />}
        />
      )}
      {section === 'addresses' && (
        <AccountResource<CustomerProfile>
          path="/api/profile"
          render={(profile) => (
            <AccountResource<CustomerAddress[]>
              path="/api/profile/addresses"
              render={(addresses) => (
                <AccountAddresses initialAddresses={addresses} profile={profile} />
              )}
            />
          )}
        />
      )}
    </div>
  );
}
