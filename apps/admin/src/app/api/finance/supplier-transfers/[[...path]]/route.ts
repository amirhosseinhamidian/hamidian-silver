import {
  financeUuid as uuid,
  forwardFinanceResource,
  type FinanceRoute,
} from '@/lib/finance/resource-bff';

type Context = { params: Promise<{ path?: string[] }> };
const routes: FinanceRoute[] = [
  { method: 'GET', path: /^(|suppliers|report)$/ },
  { method: 'GET', path: /^report\/export$/, permission: 'finance.export' },
  { method: 'GET', path: new RegExp(`^${uuid}$`, 'i') },
  {
    method: 'GET',
    path: new RegExp(`^${uuid}/documents(?:/${uuid})?$`, 'i'),
    permission: 'finance.documents.read',
  },
  { method: 'POST', path: /^$/, permission: 'finance.record' },
  { method: 'POST', path: new RegExp(`^${uuid}/returns$`, 'i'), permission: 'finance.record' },
  {
    method: 'POST',
    path: new RegExp(`^${uuid}/documents/(RECEIPT|INVOICE)$`),
    permission: 'finance.documents.write',
    multipart: true,
  },
  { method: 'PATCH', path: new RegExp(`^${uuid}$`, 'i'), permission: 'finance.correct' },
];

async function forward(request: Request, { params }: Context) {
  return forwardFinanceResource(request, (await params).path ?? [], 'supplier-transfers', routes);
}

export { forward as GET, forward as PATCH, forward as POST };
