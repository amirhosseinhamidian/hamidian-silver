import { forwardOrderMutation } from '@/lib/orders/orders-bff';

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ orderId: string }> },
) {
  const { orderId } = await params;
  return forwardOrderMutation(
    request,
    `/api/v1/orders/social/${encodeURIComponent(orderId)}/discount`,
    'PATCH',
    ['orders.social.write', 'orders.status.write', 'finance.read'],
  );
}
