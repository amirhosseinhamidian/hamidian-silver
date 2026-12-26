import { forwardFinanceOpening } from '@/lib/finance-opening/finance-opening-bff';

export function GET(request: Request) {
  return forwardFinanceOpening(request, 'transition');
}
