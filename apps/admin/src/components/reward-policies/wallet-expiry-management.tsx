import type { components } from '@hamidian/contracts';
import { WalletActionForm } from '@/components/reward-policies/wallet-action-form';
import { WalletPageLinks } from '@/components/reward-policies/wallet-customer-ledger';
import { Alert } from '@/components/ui/alert';
import { Card } from '@/components/ui/card';
import { formatAdminDateTime, formatAdminToman } from '@/lib/presentation/formatters';

export type WalletExpiryData = components['schemas']['WalletExpiryManagementDto'];

export function WalletExpiryManagement({
  data,
  userId,
  canWrite,
  lotPage,
  historyPage,
  href,
}: {
  data: WalletExpiryData | null;
  userId: string;
  canWrite: boolean;
  lotPage: number;
  historyPage: number;
  href: (lotPage: number, historyPage: number) => string;
}) {
  return (
    <Card id="wallet-expiry" title="تمدید سررسید اعتبار" className="scroll-mt-24">
      {!data ? (
        <Alert tone="warning">دریافت بسته‌ها و سابقهٔ تمدید انجام نشد.</Alert>
      ) : (
        <div className="grid gap-6 lg:grid-cols-2">
          <section aria-labelledby="extendable-lots-heading" className="min-w-0 space-y-3">
            <h3 id="extendable-lots-heading" className="font-bold">
              بسته‌های قابل تمدید
            </h3>
            <p className="text-sm text-[var(--admin-color-muted)]">
              بستهٔ فعال با ماندهٔ قابل استفاده را می‌توان تمدید کرد، به شرط آنکه اعتبار رزروشده یا
              مصرف‌شدهٔ قابل برگشت در همان بسته وجود نداشته باشد.
            </p>
            {!data.lots.length && (
              <p className="text-sm">در این صفحه بستهٔ قابل تمدیدی وجود ندارد.</p>
            )}
            <ul className="space-y-2">
              {data.lots.map((lot) => (
                <li
                  key={lot.id + lot.expiresAt}
                  className="space-y-2 rounded-lg border border-[var(--admin-color-border)] p-3 text-sm"
                >
                  <div className="flex flex-wrap justify-between gap-2 font-semibold">
                    <span>{lot.source === 'PURCHASE' ? 'پاداش خرید' : 'پاداش معرفی'}</span>
                    <span>{formatAdminToman(lot.availableToman)}</span>
                  </div>
                  <p>
                    سررسید فعلی{' '}
                    <time dateTime={lot.expiresAt}>{formatAdminDateTime(lot.expiresAt)}</time>
                  </p>
                  <p className="break-all text-xs text-[var(--admin-color-muted)]">
                    شناسهٔ بسته <bdi>{lot.id}</bdi>
                  </p>
                  {canWrite && (
                    <WalletActionForm
                      action={{
                        kind: 'expiry-extensions',
                        id: userId,
                        lotId: lot.id,
                        expectedExpiresAt: lot.expiresAt,
                      }}
                      label="تمدید این بسته"
                      fieldId={`extend-expiry-${lot.id}`}
                    />
                  )}
                </li>
              ))}
            </ul>
            <WalletPageLinks
              page={lotPage}
              hasMore={data.hasMoreLots}
              href={(next) => href(next, historyPage)}
              label="صفحه‌بندی بسته‌های قابل تمدید"
            />
          </section>
          <section aria-labelledby="wallet-expiry-history-heading" className="min-w-0 space-y-3">
            <h3 id="wallet-expiry-history-heading" className="font-bold">
              سابقهٔ تمدیدها
            </h3>
            {!data.history.length && (
              <p className="text-sm text-[var(--admin-color-muted)]">
                در این صفحه تمدیدی ثبت نشده است.
              </p>
            )}
            <ul className="space-y-2">
              {data.history.map((entry) => (
                <li
                  key={entry.id}
                  className="space-y-1.5 rounded-lg border border-[var(--admin-color-border)] p-3 text-sm"
                >
                  <time dateTime={entry.recordedAt} className="font-semibold">
                    {formatAdminDateTime(entry.recordedAt)}
                  </time>
                  <p>
                    سررسید قبلی{' '}
                    <time dateTime={entry.previousExpiresAt}>
                      {formatAdminDateTime(entry.previousExpiresAt)}
                    </time>
                  </p>
                  <p>
                    سررسید جدید{' '}
                    <time dateTime={entry.expiresAt}>{formatAdminDateTime(entry.expiresAt)}</time>
                  </p>
                  <p className="break-words">دلیل تمدید · {entry.reason}</p>
                  <details className="text-xs text-[var(--admin-color-muted)]">
                    <summary className="w-fit cursor-pointer">مشخصات ثبت</summary>
                    <p className="break-all">
                      شناسهٔ بسته <bdi>{entry.lotId}</bdi>
                    </p>
                    <p className="break-all">
                      شناسهٔ ثبت‌کننده <bdi>{entry.actorUserId}</bdi>
                    </p>
                  </details>
                </li>
              ))}
            </ul>
            <WalletPageLinks
              page={historyPage}
              hasMore={data.hasMoreHistory}
              href={(next) => href(lotPage, next)}
              label="صفحه‌بندی سابقهٔ تمدیدها"
            />
          </section>
        </div>
      )}
    </Card>
  );
}
