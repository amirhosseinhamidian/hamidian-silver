import {
  financeUuid as id,
  forwardFinanceResource,
  type FinanceRoute,
} from '@/lib/finance/resource-bff';

const routes: FinanceRoute[] = [
  { method: 'GET', path: /^(|history|report)$/ },
  { method: 'GET', path: /^orders$/, permission: 'finance.record' },
  { method: 'GET', path: new RegExp(`^${id}$`, 'i') },
  { method: 'POST', path: /^$/, permission: 'finance.record' },
  {
    method: 'POST',
    path: new RegExp(`^${id}/disbursements$`, 'i'),
    permission: 'finance.record',
    additionalPermission: 'finance.documents.write',
    multipart: true,
  },
];

async function forward(request: Request, { params }: { params: Promise<{ path?: string[] }> }) {
  return forwardFinanceResource(request, (await params).path ?? [], 'refund-queue', routes);
}

export { forward as GET, forward as POST };
