import { forwardPaymentAccounting } from '@/lib/payments/payment-accounting-bff';

export function GET(request: Request) {
  return forwardPaymentAccounting(request, '/receipt-bank-options', ['orders.status.write']);
}
