import { forwardOrderMutation } from '@/lib/orders/orders-bff';

export async function PATCH(request: Request, { params }: { params: Promise<{ action: string }> }) {
  const { action } = await params;
  if (action !== 'supply' && action !== 'issue') return new Response(null, { status: 404 });
  return forwardOrderMutation(request, '/api/v1/operations/orders/completion/' + action, 'PATCH', [
    'orders.read',
    'orders.status.write',
  ]);
}
