import type { components } from '@hamidian/contracts';

export type Refund = components['schemas']['RefundQueueItemDto'];
export type RefundPage = components['schemas']['RefundQueuePageDto'];
export type RefundReport = components['schemas']['RefundReportDto'];
export type RefundOrder = components['schemas']['RefundOrderOptionDto'];
export type Document = components['schemas']['FinanceDocumentDto'];
export const endpoint = '/api/finance/refund-queue';

export function summarizeRefunds(rows: RefundReport['rows']) {
  let total = BigInt(0);
  const days = new Map<string, bigint>();
  const channels = new Map<Refund['channel'], bigint>();
  for (const row of rows) {
    const amount = BigInt(row.amountToman);
    total += amount;
    days.set(row.day, (days.get(row.day) ?? BigInt(0)) + amount);
    channels.set(row.channel, (channels.get(row.channel) ?? BigInt(0)) + amount);
  }
  return { total, days, channels };
}
