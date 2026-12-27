import {
  AccountDashboard,
  type AccountDashboardProps,
} from '@/components/account/account-dashboard';

export function AccountPageView(props: AccountDashboardProps) {
  return (
    <main id="main-content" className="sf-container pb-[var(--sf-section-space)] pt-8 sm:pt-10">
      <header className="border-b border-[var(--sf-color-border)] pb-4 sm:pb-7">
        <h1 className="text-2xl font-semibold sm:text-4xl">حساب من</h1>
      </header>
      <div className="pt-6">
        <AccountDashboard {...props} />
      </div>
    </main>
  );
}
