import { forwardFinanceResource, type FinanceRoute } from '@/lib/finance/resource-bff';

const routes: FinanceRoute[] = [
  { method: 'GET', path: /^(|report|dashboard)$/ },
  { method: 'GET', path: /^history$/, permission: 'finance.documents.read' },
  { method: 'POST', path: /^(review|allocate|close)$/, permission: 'finance.approve' },
  {
    method: 'POST',
    path: /^reopen$/,
    permission: 'finance.approve',
    additionalPermission: 'finance.correct',
  },
  {
    method: 'POST',
    path: /^entries$/,
    permission: 'finance.approve',
    additionalPermission: 'finance.record',
  },
];

async function forward(request: Request, { params }: { params: Promise<{ path?: string[] }> }) {
  return forwardFinanceResource(request, (await params).path ?? [], 'period-accounting', routes);
}
export { forward as GET, forward as POST };
