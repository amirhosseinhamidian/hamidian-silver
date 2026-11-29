'use client';

import { useRouter } from 'next/navigation';
import { Select } from '@/components/ui/select';
import { walletOperationLabels } from '@/lib/reward-policies/wallet-operations';

const options = [
  { value: 'all', label: 'همهٔ تراکنش‌ها' },
  ...Object.entries(walletOperationLabels).map(([value, label]) => ({ value, label })),
];

export function WalletLedgerFilter({
  value,
  customerHref,
}: {
  value?: string;
  customerHref: string;
}) {
  const router = useRouter();
  return (
    <Select
      aria-label="نوع تراکنش"
      value={value ?? 'all'}
      options={options}
      onValueChange={(next) => {
        router.push(customerHref + (next === 'all' ? '' : '&kind=' + next) + '#wallet-ledger');
      }}
    />
  );
}
