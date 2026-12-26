import type { FundMovementAccess } from '@/components/finance-funds/fund-movement-actions';
import type { AdminCurrentUser } from '@/lib/auth/access-control';

export function fundMovementAccess({ permissions }: AdminCurrentUser): FundMovementAccess {
  return {
    canRecord: permissions.includes('finance.record'),
    canCorrect: permissions.includes('finance.correct'),
    canReadDocuments: permissions.includes('finance.documents.read'),
    canWriteDocuments: permissions.includes('finance.documents.write'),
    canSelectAccount: permissions.includes('finance.accounts.select'),
    canManageAccounts: permissions.includes('finance.accounts.manage'),
  };
}
