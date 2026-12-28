import type { components } from '@hamidian/contracts';

type Schemas = components['schemas'];
export type CompletionQueue = Schemas['OrderCompletionQueueDto'];
export type CompletionRow = Schemas['CompletionRowDto'];
export type CompletionSupplyRow = Pick<
  CompletionRow,
  | 'orderId'
  | 'orderNumber'
  | 'revision'
  | 'funding'
  | 'suppliedAt'
  | 'issueReason'
  | 'followUpDay'
  | 'dispatch'
  | 'carrierName'
  | 'customerSmsEnabled'
  | 'deliveryType'
>;
export type SupplyConfirmation = Schemas['ConfirmOrderSupplyDto'];
export type SupplyIssue = Schemas['ReportOrderSupplyIssueDto'];
export type RecordDispatch = Schemas['RecordOrderDispatchDto'];

export const completionPath = '/fulfillment';
export const completionViews = [
  ['supply', 'نیازمند تأمین'],
  ['dispatch', 'نمای ارسال'],
  ['all', 'همه سفارش‌ها'],
] as const;
export const completionStates = [
  ['active', 'همه موعدها'],
  ['today', 'امروز'],
  ['late', 'عقب‌افتاده'],
  ['urgent', 'فوری'],
  ['future', 'روزهای آینده'],
  ['unplanned', 'بدون برنامه'],
  ['ready', 'آماده ارسال'],
  ['history', 'تاریخچه'],
] as const;
