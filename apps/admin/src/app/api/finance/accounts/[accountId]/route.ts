import { forwardFinanceAccounts } from '@/lib/finance-accounts/finance-accounts-bff';

export async function PATCH(request: Request, context: { params: Promise<{ accountId: string }> }) {
  const { accountId } = await context.params;
  if (!/^[\da-f-]{36}$/i.test(accountId)) return new Response(null, { status: 400 });
  return forwardFinanceAccounts(request, 'finance.accounts.manage', `/${accountId}`);
}
