import { forwardFinanceResource, type FinanceRoute } from '@/lib/finance/resource-bff';

const routes: FinanceRoute[] = [
  { method: 'GET', path: /^(|history)$/ },
  { method: 'POST', path: /^manual$/, permission: 'finance.approve' },
];

async function forward(request: Request, { params }: { params: Promise<{ path?: string[] }> }) {
  return forwardFinanceResource(request, (await params).path ?? [], 'market-rates', routes);
}
export { forward as GET, forward as POST };
