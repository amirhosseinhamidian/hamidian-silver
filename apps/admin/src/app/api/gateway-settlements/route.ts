import { forwardPaymentAccounting } from '@/lib/payments/payment-accounting-bff';

export function POST(request: Request) {
  return forwardPaymentAccounting(request, '/gateway-settlements', [
    'finance.read',
    'finance.record',
  ]);
}
