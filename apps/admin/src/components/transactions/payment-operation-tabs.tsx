import { ButtonLink } from '@/components/ui/button';
import { isSofAdminNavigationEnabled } from '@/lib/navigation/sof-admin-navigation';

const tabs = [
  ['/transactions', 'گردش مالی'],
  ['/transactions?view=attempts', 'تلاش‌های پرداخت و تسویه درگاه'],
  ['/reconciliations', 'مغایرت‌های پرداخت'],
  ['/payments', 'بازیابی پرداخت'],
  ['/reward-policies/maintenance', 'تطبیق کیف پول'],
] as const;

export function PaymentOperationTabs({ current }: { current: (typeof tabs)[number][0] }) {
  if (!isSofAdminNavigationEnabled()) return null;

  return (
    <nav aria-label="تراکنش‌ها و پرداخت‌ها" className="my-5 flex flex-wrap gap-2">
      {tabs.map(([href, label]) => (
        <ButtonLink
          key={href}
          href={href}
          variant={href === current ? 'secondary' : 'outline'}
          size="sm"
          aria-current={href === current ? 'page' : undefined}
        >
          {label}
        </ButtonLink>
      ))}
    </nav>
  );
}
