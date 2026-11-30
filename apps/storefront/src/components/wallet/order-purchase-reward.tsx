import type { components } from '@hamidian/contracts';
import { FiGift } from 'react-icons/fi';
import { formatTomanPrice } from '@/lib/catalog/presentation';

type PurchaseReward = components['schemas']['CustomerPurchaseRewardDto'];
const number = new Intl.NumberFormat('fa-IR');
const labels: Record<PurchaseReward['status'], string> = {
  PROCESSING: 'در حال بررسی',
  PENDING: 'در انتظار فعال‌سازی',
  ISSUED: 'صادر شده',
  REVOKED: 'لغو شده',
};

export function OrderPurchaseReward({ reward }: { reward?: PurchaseReward }) {
  if (!reward) return null;
  const { status, amountToman, activationDelayDays } = reward;
  return (
    <section
      aria-labelledby="order-purchase-reward"
      className="space-y-3 rounded-sm border border-[var(--sf-color-border)] bg-[var(--sf-color-surface)] p-4 sm:p-5"
    >
      <h2 id="order-purchase-reward" className="flex items-center gap-2 text-lg font-semibold">
        <FiGift aria-hidden="true" className="size-5 shrink-0" />
        پاداش خرید این سفارش
      </h2>
      <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
        <strong>{labels[status]}</strong>
        {amountToman !== null && amountToman > 0 && <bdi>{formatTomanPrice(amountToman)}</bdi>}
      </p>
      {(status === 'PENDING' || status === 'PROCESSING') && (
        <p className="text-sm leading-7 text-[var(--sf-color-muted)]">
          {status === 'PROCESSING' && 'مبلغ پس از بررسی شرایط سفارش مشخص می‌شود. '}
          {activationDelayDays
            ? `پاداش پس از گذشت ${number.format(activationDelayDays)} روز از تحویل و بررسی مرجوعی فعال می‌شود.`
            : 'فعال‌شدن پاداش به تحویل سفارش و احراز شرایط مرجوعی بستگی دارد.'}
        </p>
      )}
    </section>
  );
}
