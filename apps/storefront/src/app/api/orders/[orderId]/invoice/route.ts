import { getCustomerOrderInvoice } from '@/lib/orders/customer-orders-bff';

type RouteContext = Readonly<{ params: Promise<{ orderId: string }> }>;

export async function GET(request: Request, { params }: RouteContext): Promise<Response> {
  const { orderId } = await params;
  return getCustomerOrderInvoice(
    orderId,
    new URL(request.url).searchParams.get('download') === '1',
  );
}
