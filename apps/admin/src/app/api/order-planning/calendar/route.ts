import { forwardOrderMutation } from '@/lib/orders/orders-bff';

export function PATCH(request: Request) {
  return forwardOrderMutation(request, '/api/v1/operations/orders/planning/calendar', 'PATCH', [
    'orders.read',
    'settings.write',
  ]);
}
