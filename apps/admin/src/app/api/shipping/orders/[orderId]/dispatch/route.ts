import { forwardOrderMutation } from '@/lib/orders/orders-bff';

export async function POST(request: Request, { params }: { params: Promise<{ orderId: string }> }) {
  const { orderId } = await params;
  return forwardOrderMutation(
    request,
    '/api/v1/shipping/orders/' + encodeURIComponent(orderId) + '/dispatch',
    'POST',
    ['orders.read', 'orders.status.write', 'orders.tracking.write'],
  );
}
