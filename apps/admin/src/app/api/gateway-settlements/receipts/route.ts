import { forwardPaymentAccounting } from '@/lib/payments/payment-accounting-bff';

export function GET(request: Request) {
  const provider = new URL(request.url).searchParams.get('provider') ?? '';
  return forwardPaymentAccounting(
    request,
    `/gateway-settlements/receipts?provider=${encodeURIComponent(provider)}`,
    ['finance.read', 'finance.record'],
  );
}
