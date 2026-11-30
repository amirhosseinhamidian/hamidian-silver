'use client';

import { useState } from 'react';
import { useClubResource } from '@/components/account/use-club-resource';
import { Button } from '@/components/ui/button';
import { openAuthModal } from '@/lib/auth/events';
import type { useWalletBalance } from './use-wallet-balance';
import { isWalletHistory, WalletActivity, type WalletHistory } from './wallet-activity';
import { WalletBalanceView } from './wallet-balance';
import { WalletNotifications } from './wallet-notifications';

export function AccountWalletPanel({
  wallet,
}: Readonly<{ wallet: ReturnType<typeof useWalletBalance> }>) {
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const history = useClubResource<WalletHistory>(
    `/api/wallet/ledger?page=${page}`,
    revision,
    isWalletHistory,
  );
  const { state, refresh } = wallet;
  const historyData = history.status === 'ready' ? history.data : undefined;

  if (state.status === 'anonymous' || history.status === 'anonymous') {
    return <Button onClick={openAuthModal}>برای مشاهدهٔ تاریخچهٔ اعتبار دوباره وارد شوید</Button>;
  }

  return (
    <section aria-label="کیف پول" className="space-y-5">
      <div className="rounded-[var(--sf-radius-md)] border border-[var(--sf-color-border)] p-4 sm:p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-bold">ماندهٔ کیف پول</h2>
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              refresh();
              setRevision((value) => value + 1);
            }}
          >
            به‌روزرسانی کیف پول
          </Button>
        </div>
        {state.status === 'ready' && <WalletBalanceView balance={state.balance} />}
        {state.status === 'loading' && <p role="status">در حال دریافت ماندهٔ کیف پول…</p>}
        {state.status === 'error' && <p role="alert">دریافت مانده انجام نشد. دوباره تلاش کنید.</p>}
      </div>
      {historyData && (historyData.items.length > 0 || page > 1 || historyData.hasMore) && (
        <section
          aria-labelledby="wallet-history-heading"
          className="rounded-[var(--sf-radius-md)] border border-[var(--sf-color-border)] p-4 sm:p-5"
        >
          <h2 id="wallet-history-heading" className="mb-4 text-lg font-bold">
            تاریخچهٔ اعتبار
          </h2>
          <WalletActivity items={historyData.items} showDetails />
          {(page > 1 || historyData.hasMore) && (
            <nav aria-label="صفحه‌بندی تاریخچهٔ کیف پول" className="mt-4 flex flex-wrap gap-3">
              {page > 1 && (
                <Button size="sm" variant="outline" onClick={() => setPage(page - 1)}>
                  صفحهٔ قبل
                </Button>
              )}
              {historyData.hasMore && page < 10_000 && (
                <Button size="sm" variant="outline" onClick={() => setPage(page + 1)}>
                  صفحهٔ بعد
                </Button>
              )}
            </nav>
          )}
        </section>
      )}
      {history.status === 'loading' && <p role="status">در حال دریافت تاریخچه…</p>}
      {history.status === 'error' && (
        <p role="alert">دریافت تاریخچه انجام نشد. دوباره تلاش کنید.</p>
      )}
      <WalletNotifications refreshKey={revision} />
    </section>
  );
}
