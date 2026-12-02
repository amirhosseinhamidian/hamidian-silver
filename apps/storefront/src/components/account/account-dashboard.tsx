'use client';

import { useEffect, useRef, useState } from 'react';

import type { KeyboardEvent } from 'react';

import { AccountAddressesPanel } from '@/components/account/account-addresses-panel';
import { AccountClub } from '@/components/account/account-club';
import { useClubResource } from '@/components/account/use-club-resource';
import { AccountOrdersPanel } from '@/components/account/account-orders-panel';
import { AccountProfilePanel } from '@/components/account/account-profile-panel';
import { CartRecoveryPanel } from '@/components/cart/cart-recovery-panel';
import type {
  CustomerAddress,
  CustomerOrder,
  CustomerOrderList,
  CustomerProfile,
} from '@/components/account/account-types';
import { toPersianDigits } from '@/components/account/account-types';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { Skeleton } from '@/components/ui/skeleton';
import { openAuthModal } from '@/lib/auth/events';
import { cn } from '@/lib/ui/cn';

type AccountTab = 'profile' | 'addresses' | 'orders' | 'club';
type AccountState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | {
      status: 'ready';
      profile: CustomerProfile;
      addresses: CustomerAddress[];
      orders: CustomerOrder[];
      orderCount: number;
    };

const TABS: ReadonlyArray<Readonly<{ id: AccountTab; label: string }>> = [
  { id: 'orders', label: 'سفارش‌ها' },
  { id: 'club', label: 'باشگاه مشتریان' },
  { id: 'addresses', label: 'آدرس‌ها' },
  { id: 'profile', label: 'اطلاعات حساب' },
];

async function readJson<Value>(response: Response): Promise<Value> {
  if (!response.ok) throw new Error('دریافت اطلاعات حساب انجام نشد.');
  return (await response.json()) as Value;
}

export type AccountDashboardProps = Readonly<{
  initialTab?: AccountTab;
  clubView?: 'overview' | 'history';
}>;

export function AccountDashboard({
  initialTab = 'orders',
  clubView = 'overview',
}: AccountDashboardProps) {
  const [revision, setRevision] = useState(0);
  const session = useClubResource('/api/auth/me', revision);

  if (session.status === 'loading') {
    return (
      <div aria-label="در حال دریافت حساب" className="grid gap-6 pt-8 md:grid-cols-[15rem_1fr]">
        <Skeleton className="h-52" />
        <Skeleton className="h-80" />
      </div>
    );
  }
  if (session.status === 'anonymous') {
    return (
      <EmptyState
        title={
          initialTab === 'club' ? 'برای مشاهدهٔ باشگاه وارد شوید' : 'برای مشاهده حساب وارد شوید'
        }
        description={
          initialTab === 'club'
            ? 'اعتبار و فعالیت‌های باشگاه در حساب شما نمایش داده می‌شوند.'
            : 'پس از ورود، اطلاعات حساب، آدرس‌ها و سفارش‌های شما در دسترس است.'
        }
        action={<Button onClick={openAuthModal}>ورود یا ثبت‌نام</Button>}
      />
    );
  }
  if (session.status === 'error') {
    return (
      <EmptyState
        title="خطا در دریافت حساب"
        action={<Button onClick={() => setRevision((value) => value + 1)}>تلاش دوباره</Button>}
      />
    );
  }
  return <SignedInAccountDashboard initialTab={initialTab} clubView={clubView} />;
}

function SignedInAccountDashboard({ initialTab, clubView }: Required<AccountDashboardProps>) {
  const [activeTab, setActiveTab] = useState<AccountTab>(initialTab);
  const [state, setState] = useState<AccountState>({ status: 'loading' });
  const tabRefs = useRef<Record<AccountTab, HTMLButtonElement | null>>({
    orders: null,
    club: null,
    addresses: null,
    profile: null,
  });
  const needsAccountData = activeTab !== 'club' && state.status === 'loading';

  useEffect(() => {
    if (!needsAccountData) return;
    const controller = new AbortController();
    async function load() {
      const request = { cache: 'no-store' as const, signal: controller.signal };
      try {
        const [profile, addresses, orderList] = await Promise.all([
          fetch('/api/profile', request).then(readJson<CustomerProfile>),
          fetch('/api/profile/addresses', request).then(readJson<CustomerAddress[]>),
          fetch('/api/orders', request).then(readJson<CustomerOrderList>),
        ]);
        if (!controller.signal.aborted) {
          setState({
            status: 'ready',
            profile,
            addresses,
            orders: orderList.items,
            orderCount: orderList.total,
          });
        }
      } catch {
        if (!controller.signal.aborted) {
          setState({ status: 'error', message: 'دریافت اطلاعات حساب انجام نشد.' });
        }
      }
    }
    void load();
    return () => controller.abort();
  }, [needsAccountData]);

  async function reloadAddresses() {
    const response = await fetch('/api/profile/addresses', { cache: 'no-store' });
    const addresses = await readJson<CustomerAddress[]>(response);
    setState((current) => (current.status === 'ready' ? { ...current, addresses } : current));
  }

  function handleTabKeyDown(event: KeyboardEvent<HTMLButtonElement>, currentIndex: number) {
    let nextIndex: number | null = null;

    if (event.key === 'Home') nextIndex = 0;
    if (event.key === 'End') nextIndex = TABS.length - 1;
    if (event.key === 'ArrowLeft') nextIndex = (currentIndex + 1) % TABS.length;
    if (event.key === 'ArrowRight') nextIndex = (currentIndex - 1 + TABS.length) % TABS.length;
    if (event.key === 'ArrowDown') nextIndex = (currentIndex + 1) % TABS.length;
    if (event.key === 'ArrowUp') nextIndex = (currentIndex - 1 + TABS.length) % TABS.length;

    if (nextIndex === null) return;

    event.preventDefault();
    const nextTab = TABS[nextIndex];
    setActiveTab(nextTab.id);
    tabRefs.current[nextTab.id]?.focus();
  }

  return (
    <div className="grid gap-8 pt-8 md:grid-cols-[15rem_minmax(0,1fr)] md:gap-12">
      <CartRecoveryPanel className="md:col-span-2" />
      <div className="min-w-0 md:border-l md:border-[var(--sf-color-border)]">
        <div
          role="tablist"
          aria-label="بخش‌های حساب کاربری"
          className="flex overflow-x-auto border-b border-[var(--sf-color-border)] md:block md:border-b-0"
        >
          {TABS.map((tab, index) => (
            <button
              key={tab.id}
              id={`account-tab-${tab.id}`}
              ref={(element) => {
                tabRefs.current[tab.id] = element;
              }}
              type="button"
              role="tab"
              aria-selected={activeTab === tab.id}
              aria-controls={`account-panel-${tab.id}`}
              tabIndex={activeTab === tab.id ? 0 : -1}
              onClick={() => setActiveTab(tab.id)}
              onKeyDown={(event) => handleTabKeyDown(event, index)}
              className={cn(
                'inline-flex min-w-max items-center gap-2 border-b-2 px-3 py-4 text-base font-bold transition-colors sm:px-5 sm:text-lg md:flex md:w-full md:border-b-0 md:border-l-2 md:text-right',
                activeTab === tab.id
                  ? 'border-[var(--sf-color-ink)] text-[var(--sf-color-ink)]'
                  : 'border-transparent text-[var(--sf-color-muted)] hover:text-[var(--sf-color-ink)]',
              )}
            >
              <span>{tab.label}</span>
              {tab.id === 'orders' && state.status === 'ready' ? (
                <span className="inline-flex min-w-6 items-center justify-center rounded-full bg-[var(--sf-color-surface-emphasis)] px-1.5 py-0.5 text-xs font-medium">
                  {toPersianDigits(state.orderCount)}
                </span>
              ) : null}
            </button>
          ))}
        </div>
      </div>

      <div
        id={`account-panel-${activeTab}`}
        role="tabpanel"
        aria-labelledby={`account-tab-${activeTab}`}
        tabIndex={0}
        className="min-w-0 outline-none"
      >
        {activeTab === 'club' ? <AccountClub view={clubView} /> : null}
        {activeTab !== 'club' && state.status === 'loading' && <Skeleton className="h-80" />}
        {activeTab !== 'club' && state.status === 'error' && (
          <EmptyState
            title="خطا در دریافت حساب"
            description={state.message}
            action={<Button onClick={() => setState({ status: 'loading' })}>تلاش دوباره</Button>}
          />
        )}
        {activeTab === 'profile' && state.status === 'ready' ? (
          <AccountProfilePanel
            profile={state.profile}
            onProfileChange={(profile) =>
              setState((current) =>
                current.status === 'ready' ? { ...current, profile } : current,
              )
            }
          />
        ) : null}
        {activeTab === 'addresses' && state.status === 'ready' ? (
          <AccountAddressesPanel
            addresses={state.addresses}
            profilePhone={state.profile.phone}
            reloadAddresses={reloadAddresses}
          />
        ) : null}
        {activeTab === 'orders' && state.status === 'ready' ? (
          <AccountOrdersPanel orders={state.orders} />
        ) : null}
      </div>
    </div>
  );
}
