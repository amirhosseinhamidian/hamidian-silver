import { financeUuid, forwardFinanceResource, type FinanceRoute } from '@/lib/finance/resource-bff';

const routes: FinanceRoute[] = [
  { method: 'GET', path: new RegExp(`^(?:${financeUuid})?$`, 'i') },
  {
    method: 'POST',
    path: new RegExp(`^(?:${financeUuid}/archive)?$`, 'i'),
    permission: 'finance.approve',
  },
];

async function forward(request: Request, { params }: { params: Promise<{ path?: string[] }> }) {
  return forwardFinanceResource(request, (await params).path ?? [], 'funds', routes);
}
export { forward as GET, forward as POST };
