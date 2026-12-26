import { SocialOrderForm } from '@/components/orders/social-order-form';
import { ButtonLink } from '@/components/ui/button';
import { requireAdminSession } from '@/lib/auth/session';

export const dynamic = 'force-dynamic';

export default async function NewSocialOrderPage() {
  const user = await requireAdminSession({
    permissions: ['orders.social.write'],
    returnTo: '/orders/social/new',
  });
  return (
    <main className="admin-container py-6 sm:py-8 lg:py-10">
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--admin-color-border)] pb-5">
        <h1 className="text-2xl font-black sm:text-3xl">ثبت سفارش سوشال</h1>
        <ButtonLink href="/orders?channel=SOCIAL" variant="outline">
          سفارش‌های سوشال
        </ButtonLink>
      </header>
      <SocialOrderForm
        canConfirm={user.permissions.includes('orders.status.write')}
        canSelectAccount={user.permissions.includes('finance.accounts.select')}
        canCreateAccount={user.permissions.includes('finance.accounts.manage')}
        canCreateSupplier={user.permissions.includes('pricing.write')}
      />
    </main>
  );
}
