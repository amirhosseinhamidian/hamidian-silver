'use client';

import { LoyaltyPanel } from '@/components/account/loyalty-panel';
import { Button, ButtonLink } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { AccountWalletPanel } from '@/components/wallet/account-wallet-panel';
import { useWalletBalance } from '@/components/wallet/use-wallet-balance';
import { clubPath } from '@/lib/account/club-paths';
import { openAuthModal } from '@/lib/auth/events';

export function AccountClub({ view }: { view: 'overview' | 'history' }) {
  const wallet = useWalletBalance();
  if (wallet.state.status === 'anonymous') {
    return (
      <EmptyState
        title="برای مشاهدهٔ باشگاه وارد شوید"
        description="اعتبار و فعالیت‌های باشگاه در حساب شما نمایش داده می‌شوند."
        action={<Button onClick={openAuthModal}>ورود یا ثبت‌نام</Button>}
      />
    );
  }

  return (
    <div className="space-y-6">
      <header className="border-b border-[var(--sf-color-border)] pb-5">
        {view === 'history' && (
          <ButtonLink href={clubPath} size="sm" variant="text" className="mb-3">
            بازگشت به باشگاه مشتریان
          </ButtonLink>
        )}
        <h2 className="text-2xl font-medium">
          {view === 'history' ? 'تاریخچهٔ اعتبار و تنظیمات کیف پول' : 'باشگاه مشتریان'}
        </h2>
        {view === 'overview' && (
          <p className="mt-2 text-sm leading-7 text-[var(--sf-color-muted)]">
            اعتبار، پاداش خرید و معرفی دوستان را اینجا پیگیری کنید.
          </p>
        )}
      </header>
      {view === 'history' ? (
        <AccountWalletPanel wallet={wallet} />
      ) : (
        <LoyaltyPanel wallet={wallet} />
      )}
    </div>
  );
}
