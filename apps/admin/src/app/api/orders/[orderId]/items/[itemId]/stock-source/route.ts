import { forwardOrderMutation } from '@/lib/orders/orders-bff';

export async function POST(
  request: Request,
  { params }: { params: Promise<{ orderId: string; itemId: string }> },
) {
  const { orderId, itemId } = await params;
  return forwardOrderMutation(
    request,
    `/api/v1/orders/${encodeURIComponent(orderId)}/items/${encodeURIComponent(itemId)}/stock-source`,
    'POST',
    ['orders.status.write', 'inventory.write'],
  );
}
