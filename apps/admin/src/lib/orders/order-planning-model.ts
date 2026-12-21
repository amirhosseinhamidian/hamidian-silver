import type { components } from '@hamidian/contracts';
import { formatCalendarDay } from '@/lib/presentation/dual-calendar';
import { toPersianDigits } from '@/lib/presentation/formatters';

export const planningPath = '/fulfillment/planning';

export const planningStates = [
  ['active', 'همه سفارش‌های فعال'],
  ['unplanned', 'بدون برنامه'],
  ['planned', 'برنامه‌ریزی‌شده'],
  ['today', 'موعد تأمین امروز'],
  ['late', 'عقب‌افتاده'],
  ['urgent', 'فوری'],
  ['history', 'سفارش‌های خاتمه‌یافته'],
] as const;

type PlanningSchemas = components['schemas'];
export type OrderPlan = PlanningSchemas['SavedOrderPlanDto'];
export type PlanningOrder = PlanningSchemas['PlanningOrderRowDto'];
export type PlanningCalendar = PlanningSchemas['OrderPlanningCalendarDto'];
export type PlanningData = PlanningSchemas['OrderPlanningQueueDto'];
export type SaveOrderPlans = PlanningSchemas['SaveOrderPlansDto'];

export function formatPlanningDay(day: string | null) {
  return day
    ? toPersianDigits(formatCalendarDay(Date.parse(day + 'T00:00:00Z'), 'persian'))
    : 'تعیین نشده';
}
