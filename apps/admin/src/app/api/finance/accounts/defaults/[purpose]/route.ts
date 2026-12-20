import { forwardFinanceAccounts } from '@/lib/finance-accounts/finance-accounts-bff';

export async function PUT(request: Request, context: { params: Promise<{ purpose: string }> }) {
  const { purpose } = await context.params;
  if (!['SOCIAL_RECEIPT', 'PAYOUT', 'REFUND'].includes(purpose))
    return new Response(null, { status: 400 });
  return forwardFinanceAccounts(request, 'finance.accounts.manage', `/defaults/${purpose}`);
}
