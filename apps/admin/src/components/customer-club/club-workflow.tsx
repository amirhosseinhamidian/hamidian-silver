import Link from 'next/link';
import { AdminIcon } from '@/components/layout/admin-icon';
import { ButtonLink } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import type { AdminNavigationItem } from '@/lib/navigation/admin-navigation';
import { ClubCardTitle } from './club-overview';

const descriptions: Record<string, string> = {
  'reward-policies':
    'تعیین کن کدام خرید پاداش می‌گیرد، چه زمانی فعال می‌شود و مشتری چقدر اعتبار می‌تواند مصرف کند.',
  'club-referrals':
    'برای معرف و دوستش قانون جدا بگذار. دوست می‌تواند در خرید اول هدیه بگیرد یا برای خرید بعدی اعتبار دریافت کند.',
  'club-wallet': 'مشتری را با نام یا موبایل پیدا کن و مانده، رزرو و گردش اعتبار او را ببین.',
  'club-policy-history':
    'نسخهٔ مؤثر و نسخه‌های قبلی پاداش خرید را مرور کن و پیش‌نویس را قبل از انتشار بازبینی کن.',
  'club-simulator': 'روی یک سبد نمونه، اثر تخفیف، پاداش و مصرف کیف پول را پیش از انتشار بررسی کن.',
  'club-operations': 'وضعیت صدور و صف پردازش پاداش خرید را ببین و موارد متوقف‌شده را پیگیری کن.',
  'club-referral-risk': 'پرونده‌های معرفیِ نیازمند تصمیم را بررسی کن و دلیل تأیید یا رد را ثبت کن.',
  'club-reports': 'ببین چند معرفی به خرید واجد شرایط رسیده و چه میزان هدیه یا اعتبار ثبت شده است.',
  'club-loyalty-report': 'صدور، مصرف، انقضا و برگشت اعتبار را در بازهٔ دلخواه بررسی کن.',
};

function WorkflowLink({
  item,
  emphasis = false,
}: Readonly<{ item: AdminNavigationItem; emphasis?: boolean }>) {
  return (
    <Link
      href={item.href}
      className="group flex h-full min-w-0 flex-col gap-3 rounded-xl border border-[var(--admin-color-border)] bg-[var(--admin-color-surface)] p-3 transition-colors hover:border-[var(--admin-color-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--admin-color-primary)] sm:p-4"
    >
      <span className="flex items-start gap-2.5">
        <AdminIcon
          name={item.icon}
          className={
            emphasis
              ? 'size-9 shrink-0 rounded-lg bg-[var(--admin-color-primary-soft)] p-2 text-[var(--admin-color-primary)]'
              : 'size-9 shrink-0 rounded-lg bg-[var(--admin-color-surface-hover)] p-2 text-[var(--admin-color-muted)]'
          }
        />
        <span className="pt-2 text-sm font-bold">{item.label}</span>
        <AdminIcon
          name="chevron-left"
          className="ms-auto mt-2 size-4 shrink-0 text-[var(--admin-color-subtle)] group-hover:text-[var(--admin-color-primary)]"
        />
      </span>
      <span className="text-sm leading-6 text-[var(--admin-color-muted)]">
        {descriptions[item.id] ?? item.description}
      </span>
    </Link>
  );
}

export function ClubWorkflow({ items }: Readonly<{ items: readonly AdminNavigationItem[] }>) {
  const purchases = items.find(({ id }) => id === 'reward-policies');
  const referrals = items.find(({ id }) => id === 'club-referrals');
  const wallet = items.find(({ id }) => id === 'club-wallet');
  if (!purchases && !referrals && !wallet) return null;

  return (
    <Card
      id="club-workflow"
      className="scroll-mt-6"
      title="باشگاه چطور کار می‌کند؟"
      description="پاداش خرید و معرفی دو مسیر کسب پاداش‌اند. اعتبارِ قابل استفاده در خریدهای بعدی از کیف پول مشتری مصرف می‌شود."
    >
      <div className="grid gap-3 lg:grid-cols-[minmax(0,2fr)_auto_minmax(0,1fr)] lg:items-stretch">
        <div className="grid gap-3 sm:grid-cols-2">
          {purchases && <WorkflowLink item={purchases} emphasis />}
          {referrals && <WorkflowLink item={referrals} emphasis />}
        </div>
        {wallet && (purchases || referrals) && (
          <div className="flex items-center justify-center gap-1.5 text-xs font-semibold text-[var(--admin-color-primary)] lg:max-w-24 lg:flex-col">
            <span>اعتبار صادرشده</span>
            <AdminIcon name="chevron-left" className="size-4 -rotate-90 lg:rotate-0" />
          </div>
        )}
        {wallet && <WorkflowLink item={wallet} emphasis />}
      </div>
    </Card>
  );
}

export function ClubQuickActions({ items }: Readonly<{ items: readonly AdminNavigationItem[] }>) {
  const actions = [
    { id: 'reward-policies', label: 'تنظیم سیاست پاداش' },
    { id: 'club-wallet', label: 'بررسی کیف پول مشتری' },
    { id: 'club-loyalty-report', label: 'مشاهدهٔ گزارش وفاداری' },
    { id: 'club-referral-risk', label: 'رسیدگی به پروندهٔ ریسک' },
    { id: 'club-simulator', label: 'شبیه‌سازی سیاست‌ها' },
    { id: 'club-policy-history', label: 'مرور تاریخچهٔ سیاست‌ها' },
  ].flatMap(({ id, label }) => {
    const item = items.find((item) => item.id === id);
    return item ? [{ ...item, label }] : [];
  });
  if (!actions.length) return null;

  return (
    <Card title={<ClubCardTitle icon="pulse">اقدامات سریع</ClubCardTitle>} className="min-w-0">
      <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-1">
        {actions.map((item, index) => (
          <li key={item.id}>
            <ButtonLink
              href={item.href}
              size="sm"
              variant={index === 0 ? 'primary' : 'outline'}
              leadingIcon={<AdminIcon name={item.icon} className="size-4 shrink-0" />}
              className="w-full justify-start whitespace-normal text-start"
            >
              {item.label}
            </ButtonLink>
            <p className="mt-1.5 text-xs leading-5 text-[var(--admin-color-muted)]">
              {descriptions[item.id] ?? item.description}
            </p>
          </li>
        ))}
      </ul>
    </Card>
  );
}
