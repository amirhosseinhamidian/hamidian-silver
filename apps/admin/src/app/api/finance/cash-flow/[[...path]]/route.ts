import {
  financeUuid as id,
  forwardFinanceResource,
  type FinanceRoute,
} from '@/lib/finance/resource-bff';

const routes: FinanceRoute[] = [
  { method: 'GET', path: /^(|report|review-counts)$/ },
  { method: 'GET', path: new RegExp(`^manual/${id}$`, 'i') },
  { method: 'POST', path: /^manual$/, permission: 'finance.record' },
  { method: 'PATCH', path: new RegExp(`^manual/${id}$`, 'i'), permission: 'finance.correct' },
  { method: 'POST', path: new RegExp(`^manual/${id}/void$`, 'i'), permission: 'finance.void' },
  {
    method: 'GET',
    path: new RegExp(
      `^documents/(supplier|supplier-return|plating|expense|journal|refund-payout)/${id}(?:/${id})?$`,
      'i',
    ),
    permission: 'finance.documents.read',
  },
];

async function forward(request: Request, { params }: { params: Promise<{ path?: string[] }> }) {
  return forwardFinanceResource(request, (await params).path ?? [], 'cash-flow', routes);
}

export { forward as GET, forward as PATCH, forward as POST };
