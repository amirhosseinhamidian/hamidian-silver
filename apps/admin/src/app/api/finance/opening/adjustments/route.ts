import { forwardFinanceOpening } from '@/lib/finance-opening/finance-opening-bff';

export function POST(request: Request) {
  return forwardFinanceOpening(request, 'adjustments');
}
