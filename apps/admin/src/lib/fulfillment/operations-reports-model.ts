import type { components } from '@hamidian/contracts';

type Schemas = components['schemas'];
export type DailyPurchaseList = Schemas['DailyPurchaseListDto'];
export type PurchaseGroup = Schemas['PurchaseSupplierGroupDto'];
export type PurchaseItem = Schemas['PurchaseItemDto'];
export type ShipmentTrackingView = Schemas['ShipmentTrackingViewDto'];
export type ShipmentTrackingRow = Schemas['ShipmentTrackingRowDto'];

export const purchasePath = '/fulfillment/purchase-list';
export const trackingPath = '/fulfillment/tracking';

export const purchaseWindows = [
  ['day', 'موعد همین روز'],
  ['before', 'موعدهای پیش از این روز'],
  ['unplanned', 'بدون برنامه'],
] as const;

export const trackingStates = [
  ['active', 'همهٔ مرسولات فعال'],
  ['in-transit', 'در مسیر'],
  ['follow-up', 'نیازمند پیگیری'],
  ['late', 'تأخیر در تحویل'],
  ['history', 'همهٔ سوابق'],
  ['delivered', 'تحویل‌شده'],
] as const;

export function reportDay(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value < '2000-01-01')
    return false;
  const date = new Date(value + 'T00:00:00Z');
  return Number.isFinite(+date) && date.toISOString().slice(0, 10) === value;
}
