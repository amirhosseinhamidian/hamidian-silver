import { financeUuid, forwardFinanceResource, type FinanceRoute } from '@/lib/finance/resource-bff';

const routes: FinanceRoute[] = [
  { method: 'GET', path: /^(performance|cash|suppliers)$/ },
  {
    method: 'GET',
    path: new RegExp(`^(documents|ledger(?:/${financeUuid})?)$`, 'i'),
    permission: 'finance.documents.read',
  },
  { method: 'GET', path: /^export$/, permission: 'finance.export' },
  {
    method: 'GET',
    path: /^package$/,
    permission: 'finance.export',
    additionalPermission: 'finance.documents.read',
  },
];

export async function GET(request: Request, { params }: { params: Promise<{ path?: string[] }> }) {
  return forwardFinanceResource(request, (await params).path ?? [], 'reports-v2', routes);
}
