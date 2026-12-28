import { cookies } from 'next/headers';

import { evaluateAdminAccess } from '@/lib/auth/access-control';
import { getAdminCurrentUser } from '@/lib/auth/session';
import { SESSION_COOKIE_NAME } from '@/lib/auth/session-cookie';
import { readJsonResponse, requestAdminCatalog } from '@/lib/catalog/catalog-api';
import type { CompletionQueue } from '@/lib/fulfillment/order-completion-model';
import type { OrderWorkflow } from '@/lib/fulfillment/order-workflow-model';
import {
  adminOrderIdPattern,
  orderCardCustomer,
  parseAdminOrders,
} from '@/lib/orders/orders-model';
import { isPlatingFulfillmentStatus } from '@/lib/plating-operations/plating-operations-model';

function reply(body: unknown, status = 200) {
  return Response.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } });
}

export async function GET(request: Request, { params }: { params: Promise<{ orderId: string }> }) {
  const token = (await cookies()).get(SESSION_COOKIE_NAME)?.value;
  if (!token) return reply({ message: 'نشست مدیریتی منقضی شده است.' }, 401);
  const access = evaluateAdminAccess(await getAdminCurrentUser(), ['orders.read']);
  if (access !== 'granted')
    return reply({ message: 'دسترسی لازم را ندارید.' }, access === 'unauthenticated' ? 401 : 403);

  const { orderId } = await params;
  if (!adminOrderIdPattern.test(orderId))
    return reply({ message: 'شناسهٔ سفارش معتبر نیست.' }, 400);

  try {
    const read = (path: string) => requestAdminCatalog(path, token, { signal: request.signal });
    const response = await read('/api/v1/orders?' + new URLSearchParams({ orderId, limit: '1' }));
    if (!response.ok)
      return reply({ message: 'دریافت اطلاعات سفارش ناموفق بود.' }, response.status);
    const orders = parseAdminOrders(await readJsonResponse(response), {
      allowIncompleteIdentity: true,
    });
    if (!orders) return reply({ message: 'پاسخ جزئیات سفارش معتبر نیست.' }, 502);
    const order = orders.find(({ id }) => id === orderId);
    if (!order) return reply({ message: 'سفارش پیدا نشد.' }, 404);

    const history = ['SHIPPED', 'DELIVERED', 'CANCELLED', 'EXPIRED'].includes(order.status);
    const query = new URLSearchParams({
      view: 'all',
      orderId,
      ...(history && { state: 'history' }),
    });
    const [queue, platingResult] = await Promise.all([
      read('/api/v1/operations/orders/completion?' + query),
      order.platingTotalToman > 0 ? read(`/api/v1/operations/plating/orders/${orderId}`) : null,
    ]);
    if (!queue.ok) return reply({ message: 'دریافت وضعیت تأمین ناموفق بود.' }, queue.status);
    const platingBlocked = platingResult?.status === 409;
    if (platingResult && !platingResult.ok && !platingBlocked) {
      return reply({ message: 'دریافت وضعیت آبکاری ناموفق بود.' }, platingResult.status);
    }
    const queueData = (await readJsonResponse(queue)) as CompletionQueue | null;
    const plating = platingResult?.ok
      ? ((await readJsonResponse(platingResult)) as {
          orderId?: string;
          fulfillmentStatus?: unknown;
        } | null)
      : null;
    const platingStatus = plating?.fulfillmentStatus;
    const hasPlatingStatus = isPlatingFulfillmentStatus(platingStatus);
    if (
      !Array.isArray(queueData?.orders) ||
      (platingResult?.ok && (plating?.orderId !== orderId || !hasPlatingStatus))
    ) {
      return reply({ message: 'پاسخ وضعیت مراحل سفارش معتبر نیست.' }, 502);
    }

    const supply = queueData.orders.find((row) => row.orderId === orderId) ?? null;
    if (supply && supply.status !== order.status) {
      return reply({ message: 'وضعیت سفارش تغییر کرده است. مراحل را دوباره دریافت کنید.' }, 409);
    }
    const { shipment, shippingSelection } = order;
    const customerSmsEnabled =
      order.customerSmsEnabled !== false && supply?.customerSmsEnabled !== false;
    const data: OrderWorkflow = {
      orderId,
      orderNumber: order.orderNumber,
      customer: orderCardCustomer(
        supply?.customer || order.customer.name,
        supply?.recipientName || order.address?.recipientName,
        supply?.customerPhone || order.customer.phone || order.address?.phone,
      ).title,
      channel: order.channel ?? 'WEBSITE',
      status: order.status,
      paid: order.payment?.status === 'PAID',
      customerSmsEnabled,
      supply: supply && {
        orderId: supply.orderId,
        orderNumber: supply.orderNumber,
        revision: supply.revision,
        funding: supply.funding,
        suppliedAt: supply.suppliedAt,
        issueReason: supply.issueReason,
        followUpDay: supply.followUpDay,
        dispatch: supply.dispatch,
        carrierName: supply.carrierName,
        customerSmsEnabled,
        deliveryType:
          shipment?.deliveryType ?? shippingSelection?.deliveryType ?? supply.deliveryType,
      },
      plating: platingBlocked ? 'BLOCKED' : hasPlatingStatus ? platingStatus : null,
      items: order.items.map(({ id, productName, quantity }) => ({ id, productName, quantity })),
      shippingSelection: shippingSelection && {
        carrierId: shippingSelection.carrierId,
        carrierName: shippingSelection.carrierName,
        deliveryType: shippingSelection.deliveryType,
      },
      shipment: shipment && {
        status: shipment.status,
        providerCreationState: shipment.providerCreationState,
        providerShipmentId: shipment.providerShipmentId,
        deliveryType: shipment.deliveryType,
        serviceName: shipment.serviceName,
        trackingCode: shipment.trackingCode,
      },
    };
    return reply(data);
  } catch {
    return reply({ message: 'دریافت مراحل سفارش ناموفق بود. دوباره تلاش کنید.' }, 502);
  }
}
