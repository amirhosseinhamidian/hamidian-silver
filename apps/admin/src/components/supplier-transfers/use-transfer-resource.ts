'use client';

import { useFinanceResource } from '@/components/finance/use-finance-resource';
import { transferEndpoint } from '@/lib/supplier-transfers/client';

export function useTransferResource<T>(path: string | null, revision = 0) {
  return useFinanceResource<T>(path === null ? null : `${transferEndpoint}${path}`, revision);
}
