'use client';

import type { components } from '@hamidian/contracts';
import { useState, type ReactNode } from 'react';
import {
  FiChevronLeft,
  FiClock,
  FiCreditCard,
  FiGift,
  FiLayers,
  FiRefreshCw,
  FiUsers,
} from 'react-icons/fi';
import type { CustomerOrderList } from '@/components/account/account-types';
import { toPersianDigits } from '@/components/account/account-types';
import { useClubResource } from '@/components/account/use-club-resource';
import { Button, ButtonLink, buttonClassName } from '@/components/ui/button';
import {
  isWalletHistory,
  WalletActivity,
  walletSourceLabels,
  type WalletHistory,
} from '@/components/wallet/wallet-activity';
import type { useWalletBalance } from '@/components/wallet/use-wallet-balance';
import { WalletNotifications } from '@/components/wallet/wallet-notifications';
import { clubHistoryPath } from '@/lib/account/club-paths';
import { openAuthModal } from '@/lib/auth/events';
import { formatTomanPrice } from '@/lib/catalog/presentation';
import {
  referralPath,
  referralRewardLabels,
  type ReferralOverview,
} from '@/lib/referrals/presentation';
import type { WalletBalance } from '@/lib/wallet/wallet-presentation';

const card =
  'min-w-0 rounded-[var(--sf-radius-md)] border border-[var(--sf-color-border)] bg-[var(--sf-color-canvas)] p-4 sm:p-5';
const secondaryText = 'text-sm leading-7 text-[var(--sf-color-muted)]';
type ClubTerms = components['schemas']['CustomerClubTermsDto'];
type Source = NonNullable<WalletBalance['sourceBalances']>[number];

function isReferralOverview(value: ReferralOverview) {
  return typeof value.enabled === 'boolean' && Array.isArray(value.outgoing?.items);
}

function isClubTerms(value: ClubTerms) {
  return (
    typeof value.purchaseRewardEnabled === 'boolean' &&
    typeof value.walletCheckoutEnabled === 'boolean'
  );
}

function isOrderList(value: CustomerOrderList) {
  return Array.isArray(value.items);
}

function CreditBalanceCards({ balance }: { balance: WalletBalance }) {
  const hasPendingBalance = balance.pendingToman > 0;

  return (
    <section aria-label="ماندهٔ اعتبار" className="space-y-3">
      <div
        className={`grid overflow-hidden rounded-[var(--sf-radius-md)] border border-[var(--sf-color-border)] md:overflow-visible md:border-0 ${
          hasPendingBalance
            ? 'divide-y divide-[var(--sf-color-border)] md:grid-cols-2 md:gap-4 md:divide-y-0'
            : ''
        }`}
      >
        <div className="min-w-0 rounded-[var(--sf-radius-md)] bg-emerald-50/50 p-4 sm:p-5 md:border md:border-emerald-200">
          <h2 className="flex items-center gap-3 text-sm font-bold sm:text-base">
            <FiCreditCard aria-hidden="true" className="size-5 shrink-0 text-emerald-900" />
            اعتبار قابل استفاده
          </h2>
          <p className="mt-3 text-2xl font-bold text-emerald-950 [overflow-wrap:anywhere] sm:text-3xl">
            <bdi>{formatTomanPrice(balance.availableToman)}</bdi>
          </p>
          {balance.availableToman === 0 && (
            <p className={`mt-2 ${secondaryText}`}>فعلاً اعتبار قابل مصرف ندارید.</p>
          )}
        </div>
        {hasPendingBalance && (
          <div className="min-w-0 rounded-[var(--sf-radius-md)] bg-amber-50/40 p-4 sm:p-5 md:border md:border-amber-200">
            <h2 className="flex items-center gap-3 text-sm font-bold sm:text-base">
              <FiClock aria-hidden="true" className="size-5 shrink-0 text-amber-900" />
              در انتظار فعال‌سازی
            </h2>
            <p className="mt-3 text-2xl font-bold text-amber-950 [overflow-wrap:anywhere] sm:text-3xl">
              <bdi>{formatTomanPrice(balance.pendingToman)}</bdi>
            </p>
            <p className={`mt-2 ${secondaryText}`}>
              پس از احراز شرایط، به اعتبار قابل استفاده اضافه می‌شود.
            </p>
          </div>
        )}
      </div>
      {balance.reservedToman > 0 && (
        <p className={secondaryText}>
          اعتبار رزروشده برای پرداخت{' '}
          <bdi className="font-semibold">{formatTomanPrice(balance.reservedToman)}</bdi>
        </p>
      )}
    </section>
  );
}

function SourceBalances({ sources }: { sources: readonly Source[] }) {
  const hasBalance = sources.some(
    ({ availableToman, pendingToman, reservedToman, expiredToman }) =>
      availableToman !== 0 || pendingToman !== 0 || reservedToman !== 0 || expiredToman !== 0,
  );
  if (!hasBalance) return null;
  return (
    <details className={card}>
      <summary className="cursor-pointer font-semibold">جزئیات مانده به تفکیک منبع</summary>
      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        {sources.map((item) => (
          <section
            key={item.source}
            aria-label={walletSourceLabels[item.source]}
            className="min-w-0 rounded-sm bg-[var(--sf-color-surface)] p-3"
          >
            <h3 className="font-bold">{walletSourceLabels[item.source]}</h3>
            <dl className="mt-2 space-y-1 text-sm">
              {(
                [
                  ['قابل استفاده', item.availableToman],
                  ['در انتظار فعال‌سازی', item.pendingToman],
                  ['رزروشده', item.reservedToman],
                  ['منقضی‌شده', item.expiredToman],
                ] as const
              ).map(([label, amount]) => (
                <div key={label} className="flex flex-wrap justify-between gap-x-3 leading-7">
                  <dt>{label}</dt>
                  <dd>
                    <bdi>{formatTomanPrice(amount)}</bdi>
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
    </details>
  );
}

function ReferralCard({ data, children }: { data?: ReferralOverview; children?: ReactNode }) {
  const recent = data?.outgoing.items ?? [];
  const inReview = recent.filter(({ rewardStatus }) => rewardStatus === 'IN_REVIEW').length;
  const awaiting = recent.filter(
    ({ rewardStatus, status }) =>
      rewardStatus === 'PENDING' || (!rewardStatus && status === 'FIRST_PURCHASE_CONFIRMED'),
  ).length;
  const latest = recent[0];
  const inviteLabel =
    data?.enabled && data.referrerEligible
      ? data.code
        ? 'دعوت از دوستان'
        : 'دریافت کد دعوت'
      : 'مشاهدهٔ وضعیت معرفی';

  return (
    <section
      aria-labelledby="club-invite"
      className={`${card} space-y-3 lg:col-start-2 lg:row-start-1`}
    >
      <h2 id="club-invite" className="flex items-center gap-3 text-lg font-bold">
        <FiUsers aria-hidden="true" className="size-5 shrink-0" />
        معرفی دوستان
      </h2>
      {children}
      {data && (
        <>
          {inReview > 0 ? (
            <p className="inline-block rounded-full bg-amber-50 px-3 py-1 text-sm font-semibold text-amber-900">
              {data.outgoing.hasMore ? 'در معرفی‌های اخیر، ' : ''}
              {toPersianDigits(inReview)} معرفی در انتظار بررسی
            </p>
          ) : awaiting > 0 ? (
            <p className={secondaryText}>
              {data.outgoing.hasMore ? 'در معرفی‌های اخیر، ' : ''}
              {toPersianDigits(awaiting)} معرفی در انتظار تأیید شرایط پاداش
            </p>
          ) : latest ? (
            <p className={secondaryText}>
              {
                referralRewardLabels[
                  latest.rewardStatus ??
                    (latest.status === 'EXPIRED' ? 'EXPIRED' : 'AWAITING_PURCHASE')
                ]
              }
            </p>
          ) : (
            <p className={secondaryText}>هنوز معرفی‌ای از طرف شما ثبت نشده است.</p>
          )}
          {!data.enabled ? (
            <p className={secondaryText}>ثبت معرفی جدید در حال حاضر غیرفعال است.</p>
          ) : !data.referrerEligible ? (
            <p className={secondaryText}>
              برای دریافت کد، ابتدا باید یک سفارش پرداخت‌شده و تحویل‌گرفته‌شده داشته باشید.
            </p>
          ) : !data.code ? (
            <p className={secondaryText}>هنوز کد دعوتی برای حساب شما نمایش داده نمی‌شود.</p>
          ) : (
            <p className={secondaryText}>
              لینک دعوت و وضعیت پاداش دوستان معرفی‌شده را مشاهده کنید.
            </p>
          )}
        </>
      )}
      {/* Camera permissions are set when the browser loads the referral document. */}
      <a
        href={referralPath}
        className={buttonClassName({
          variant: data?.enabled && data.referrerEligible ? 'solid' : 'outline',
          className: 'mt-1 w-full sm:w-auto',
        })}
      >
        {inviteLabel}
      </a>
    </section>
  );
}

function PurchaseRewardCard({
  source,
  terms,
  unavailable,
}: {
  source?: Source;
  terms?: ClubTerms;
  unavailable: boolean;
}) {
  return (
    <section
      aria-labelledby="club-purchase-reward"
      className={`${card} space-y-3 lg:col-start-1 lg:row-start-1`}
    >
      <h2 id="club-purchase-reward" className="flex items-center gap-3 text-lg font-bold">
        <FiGift aria-hidden="true" className="size-5 shrink-0" />
        پاداش خرید
      </h2>
      {source &&
        (source.pendingToman > 0 ? (
          <p className="flex flex-wrap items-baseline gap-2 text-sm">
            <bdi className="font-bold">{formatTomanPrice(source.pendingToman)}</bdi>
            <span className="rounded-full bg-amber-50 px-2 py-0.5 text-xs text-amber-900">
              در انتظار فعال‌سازی
            </span>
          </p>
        ) : source.availableToman > 0 ? (
          <p className="text-sm">
            <bdi className="font-bold">{formatTomanPrice(source.availableToman)}</bdi> اعتبار قابل
            استفاده از پاداش خرید
          </p>
        ) : (
          <p className={secondaryText}>فعلاً پاداش خرید فعال یا در انتظار ندارید.</p>
        ))}
      {terms?.purchaseRewardEnabled === false && (
        <p className={secondaryText}>صدور پاداش خرید جدید فعلاً غیرفعال است.</p>
      )}
      <details>
        <summary className="w-fit cursor-pointer py-2 text-sm font-semibold underline underline-offset-4">
          شرایط پاداش
        </summary>
        {!terms ? (
          <p className={secondaryText} role={unavailable ? 'alert' : 'status'}>
            {unavailable ? 'دریافت شرایط فعلی پاداش انجام نشد.' : 'در حال دریافت شرایط پاداش…'}
          </p>
        ) : (
          <div className={`space-y-2 ${secondaryText}`}>
            {terms.purchaseRewardEnabled && (
              <p>
                مبلغ پاداش طبق سیاست همان سفارش تعیین می‌شود. برای خرید واجد شرایط،
                {terms.activationDelayDays === 0
                  ? ' پس از تحویل '
                  : terms.activationDelayDays !== null
                    ? ` پس از ${toPersianDigits(terms.activationDelayDays)} روز از تحویل `
                    : ' پس از تحویل '}
                و بررسی وضعیت مرجوعی فعال می‌شود.
                {terms.expiryDays !== null &&
                  ` مهلت مصرف در سیاست فعلی ${toPersianDigits(terms.expiryDays)} روز از فعال‌سازی است.`}
              </p>
            )}
            <p>
              {terms.walletCheckoutEnabled
                ? 'مبلغ قابل استفاده در هر سفارش بر اساس کالاهای واجد شرایط و سقف مصرف، در مرحلهٔ پرداخت مشخص می‌شود.'
                : 'مصرف اعتبار در پرداخت فعلاً غیرفعال است.'}
            </p>
          </div>
        )}
      </details>
    </section>
  );
}

export function LoyaltyPanel({ wallet }: { wallet: ReturnType<typeof useWalletBalance> }) {
  const [revision, setRevision] = useState(0);
  const referral = useClubResource<ReferralOverview>(
    '/api/referrals?page=1',
    revision,
    isReferralOverview,
  );
  const history = useClubResource<WalletHistory>(
    '/api/wallet/ledger?page=1',
    revision,
    isWalletHistory,
  );
  const terms = useClubResource<ClubTerms>('/api/wallet/club-terms', revision, isClubTerms);
  const orders = useClubResource<CustomerOrderList>('/api/orders', revision, isOrderList);
  const balance = wallet.state.status === 'ready' ? wallet.state.balance : undefined;
  const recentHistory = history.status === 'ready' ? history.data.items.slice(0, 3) : [];
  const showSettingsLink =
    history.status === 'error' || (history.status === 'ready' && !recentHistory.length);
  const failedPayment =
    orders.status === 'ready'
      ? orders.data.items.find(
          ({ status, payment }) =>
            status === 'PENDING_PAYMENT' &&
            (payment?.latestAttemptFailed ||
              payment?.rejectionReason ||
              payment?.status === 'RECONCILIATION_REQUIRED'),
        )
      : undefined;

  if ([referral.status, history.status, terms.status, orders.status].includes('anonymous')) {
    return <Button onClick={openAuthModal}>برای مشاهدهٔ باشگاه دوباره وارد شوید</Button>;
  }

  return (
    <section aria-label="خلاصهٔ باشگاه مشتریان" className="space-y-4">
      <div className="flex flex-wrap items-center justify-end gap-2">
        {showSettingsLink && (
          <ButtonLink
            href={`${clubHistoryPath}#wallet-notifications-heading`}
            size="sm"
            variant="text"
          >
            تنظیمات اعلان کیف پول
          </ButtonLink>
        )}
        <Button
          size="sm"
          variant="outline"
          onClick={() => {
            wallet.refresh();
            setRevision((value) => value + 1);
          }}
        >
          <FiRefreshCw aria-hidden="true" className="size-4" />
          به‌روزرسانی باشگاه
        </Button>
      </div>
      {balance ? (
        <CreditBalanceCards balance={balance} />
      ) : (
        <div className={card}>
          {wallet.state.status === 'error' ? (
            <p role="alert">دریافت ماندهٔ اعتبار انجام نشد. دوباره تلاش کنید.</p>
          ) : (
            <p role="status">در حال دریافت ماندهٔ اعتبار…</p>
          )}
        </div>
      )}
      {balance && <WalletNotifications refreshKey={revision} reminderOnly />}
      <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <ReferralCard data={referral.status === 'ready' ? referral.data : undefined}>
          {referral.status === 'loading' && (
            <p role="status" className={secondaryText}>
              در حال دریافت وضعیت معرفی…
            </p>
          )}
          {referral.status === 'error' && (
            <p role="alert" className={secondaryText}>
              دریافت وضعیت معرفی انجام نشد.
            </p>
          )}
        </ReferralCard>
        <PurchaseRewardCard
          source={balance?.sourceBalances?.find(({ source }) => source === 'PURCHASE')}
          terms={terms.status === 'ready' ? terms.data : undefined}
          unavailable={terms.status === 'error'}
        />
      </div>
      {recentHistory.length > 0 && (
        <section aria-labelledby="club-history" className={card}>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 id="club-history" className="flex items-center gap-3 text-lg font-bold">
              <FiLayers aria-hidden="true" className="size-5 shrink-0" />
              تاریخچهٔ اعتبار
            </h2>
            <ButtonLink href={clubHistoryPath} size="sm" variant="text">
              مشاهدهٔ تاریخچهٔ کامل اعتبار
              <FiChevronLeft aria-hidden="true" className="size-4" />
            </ButtonLink>
          </div>
          <WalletActivity items={recentHistory} />
        </section>
      )}
      {history.status === 'loading' && (
        <p role="status" className={secondaryText}>
          در حال دریافت تاریخچهٔ اعتبار…
        </p>
      )}
      {history.status === 'error' && (
        <p role="alert" className={secondaryText}>
          دریافت تاریخچهٔ اعتبار انجام نشد.
        </p>
      )}
      {balance?.sourceBalances && <SourceBalances sources={balance.sourceBalances} />}
      {failedPayment && (
        <aside aria-labelledby="loyalty-payment" className={card}>
          <h2 id="loyalty-payment" className="font-bold">
            پیگیری پرداخت
          </h2>
          <p className={`mt-2 ${secondaryText}`}>
            {failedPayment.payment?.status === 'RECONCILIATION_REQUIRED'
              ? 'نتیجهٔ پرداخت در حال بررسی است. وضعیت سفارش را پیش از پرداخت دوباره ببینید.'
              : failedPayment.payment?.method === 'CARD_TO_CARD'
                ? 'رسید پرداخت تأیید نشده است. وضعیت سفارش و اعتبار رزروشده را بررسی کنید.'
                : 'تلاش قبلی پرداخت ناموفق بود. وضعیت سفارش و اعتبار را بررسی کنید.'}
          </p>
          <ButtonLink
            size="sm"
            variant="text"
            href={`/account/orders/${encodeURIComponent(failedPayment.id)}`}
          >
            مشاهدهٔ وضعیت سفارش
          </ButtonLink>
        </aside>
      )}
    </section>
  );
}
