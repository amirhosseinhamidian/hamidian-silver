import { forwardProductStockRead } from '@/lib/inventory/inventory-bff';

export function GET(request: Request) {
  return forwardProductStockRead(request);
}
