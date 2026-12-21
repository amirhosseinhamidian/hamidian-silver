import { PaymentOperationTabs } from '@/components/transactions/payment-operation-tabs';
import { PaymentReconciliationView } from '@/components/payments/payment-reconciliation-view';
import { Badge } from '@/components/ui/badge';
import { ButtonLink } from '@/components/ui/button';
import { requireAdminSession } from '@/lib/auth/session';
import { adminOrderIdPattern } from '@/lib/orders/orders-model';
import { loadPaymentReconciliations } from '@/lib/payments/payment-reconciliation-data';
import { formatAdminInteger } from '@/lib/presentation/formatters';

export const dynamic = 'force-dynamic';

type ReconciliationsPageProps = Readonly<{ searchParams: Promise<{ orderId?: string }> }>;

export default async function ReconciliationsPage({ searchParams }: ReconciliationsPageProps) {
  const user = await requireAdminSession({
    permissions: ['finance.read'],
  });
  const query = await searchParams;
  const orderId =
    typeof query.orderId === 'string' && adminOrderIdPattern.test(query.orderId)
      ? query.orderId
      : undefined;
  const data = await loadPaymentReconciliations(orderId);

  return (
    <main className="admin-container py-6 sm:py-8 lg:py-10">
      <header className="border-b border-[var(--admin-color-border)] pb-6">
        <Badge tone="info">مرحله {formatAdminInteger(20)}</Badge>
        <h1 className="mt-3 text-2xl font-black sm:text-3xl">تطبیق و رفع مغایرت پرداخت</h1>
        {orderId ? (
          <div className="mt-3 flex flex-wrap gap-2">
            <Badge tone="info">مغایرت‌های سفارش انتخاب‌شده</Badge>
            <ButtonLink href="/reconciliations" variant="outline" size="sm">
              همهٔ مغایرت‌ها
            </ButtonLink>
            {user.permissions.includes('orders.read') ? (
              <ButtonLink href={`/orders?orderId=${orderId}`} variant="outline" size="sm">
                بازگشت به سفارش
              </ButtonLink>
            ) : null}
          </div>
        ) : null}
        <p className="mt-2 max-w-3xl text-sm leading-7 text-[var(--admin-color-muted)]">
          پرداخت‌های مغایر را با پنل درگاه تطبیق دهید، شواهد تصمیم را ثبت کنید و سابقه کامل موارد
          رفع‌شده را مشاهده کنید.
        </p>
      </header>
      <PaymentOperationTabs current="/reconciliations" />
      <PaymentReconciliationView
        {...data}
        canWrite={user.permissions.includes('finance.write')}
        canRecover={
          user.permissions.includes('finance.write') &&
          user.permissions.includes('orders.status.write')
        }
      />
    </main>
  );
}
