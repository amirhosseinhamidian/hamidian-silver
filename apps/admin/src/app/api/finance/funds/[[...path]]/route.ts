import { financeUuid, forwardFinanceResource, type FinanceRoute } from '@/lib/finance/resource-bff';

const matches = (path: string) => new RegExp(`^${path}$`, 'i');
const move = `${financeUuid}/movements/${financeUuid}`;
const routes: FinanceRoute[] = [
  { method: 'GET', path: matches('(?:overview|history|allocations)') },
  {
    method: 'POST',
    path: matches('allocations/approve'),
    permission: 'finance.approve',
    managerOnly: true,
  },
  {
    method: 'POST',
    path: matches(`${financeUuid}/allocation-rule`),
    permission: 'finance.approve',
  },
  { method: 'GET', path: matches(`(?:${financeUuid}(?:/movements)?)?`) },
  { method: 'POST', path: matches(`(?:${financeUuid}/archive)?`), permission: 'finance.approve' },
  {
    method: 'POST',
    path: matches(`${financeUuid}/movements`),
    multipart: true,
    permission: 'finance.record',
  },
  { method: 'POST', path: matches(`${move}/reverse`), permission: 'finance.correct' },
  {
    method: 'GET',
    path: matches(`${move}/documents(?:/${financeUuid})?`),
    permission: 'finance.documents.read',
  },
];

async function forward(request: Request, { params }: { params: Promise<{ path?: string[] }> }) {
  return forwardFinanceResource(request, (await params).path ?? [], 'funds', routes);
}
export { forward as GET, forward as POST };
