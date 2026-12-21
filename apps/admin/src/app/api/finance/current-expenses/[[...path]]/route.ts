import {
  financeUuid as id,
  forwardFinanceResource,
  type FinanceRoute,
} from '@/lib/finance/resource-bff';

const routes: FinanceRoute[] = [
  { method: 'GET', path: /^(|report|categories|reminders)$/ },
  { method: 'GET', path: new RegExp(`^${id}$`, 'i') },
  {
    method: 'GET',
    path: new RegExp(`^${id}/documents(?:/${id})?$`, 'i'),
    permission: 'finance.documents.read',
  },
  { method: 'POST', path: /^$/, permission: 'finance.record' },
  { method: 'PATCH', path: new RegExp(`^${id}$`, 'i'), permission: 'finance.correct' },
  { method: 'POST', path: /^categories$/, permission: 'finance.write' },
  { method: 'PATCH', path: new RegExp(`^categories/${id}$`, 'i'), permission: 'finance.write' },
  {
    method: 'POST',
    path: new RegExp(`^${id}/documents$`, 'i'),
    permission: 'finance.documents.write',
    multipart: true,
  },
];

async function forward(request: Request, { params }: { params: Promise<{ path?: string[] }> }) {
  return forwardFinanceResource(request, (await params).path ?? [], 'current-expenses', routes);
}

export { forward as GET, forward as PATCH, forward as POST };
