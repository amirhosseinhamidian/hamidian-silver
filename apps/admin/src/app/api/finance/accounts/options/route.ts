import { forwardFinanceAccounts } from '@/lib/finance-accounts/finance-accounts-bff';

export function GET(request: Request) {
  return forwardFinanceAccounts(request, 'finance.accounts.select', '/options');
}
