import type { components } from '@hamidian/contracts';

export type Flow = components['schemas']['FinanceFlowRowDto'];
export type FlowList = components['schemas']['FinanceFlowListDto'];
export type FlowReport = components['schemas']['FinanceFlowReportRowDto'];
export type ReviewCounts = components['schemas']['FinanceReviewCountsDto'];
export type Manual = components['schemas']['ManualDetailDto'];
export type FinanceDocument = components['schemas']['FinanceDocumentDto'];
export const flowEndpoint = '/api/finance/cash-flow';

export const flowMethods: Record<Flow['method'], string> = {
  GATEWAY: 'درگاه',
  CARD: 'کارت‌به‌کارت',
  BANK: 'بانکی',
  CASH: 'صندوق نقدی',
  UNKNOWN: 'نامشخص',
};
export const flowStatuses: Record<Flow['status'], string> = {
  CONFIRMED: 'قطعی',
  REVIEW: 'نیازمند بررسی',
  VOID: 'ابطال‌شده',
};
export const manualKinds: Record<Manual['kind'], string> = {
  TRANSFER: 'انتقال بین حساب‌ها',
  NON_OPERATING_RECEIPT: 'ورود وجه غیرعملیاتی',
  OWNER_WITHDRAWAL: 'برداشت غیرعملیاتی',
};

export function flowSummary(rows: readonly FlowReport[]) {
  const zero = BigInt(0);
  const days = new Map<string, { incoming: bigint; outgoing: bigint }>();
  const methods = new Map<Flow['method'], bigint>();
  let incoming = zero;
  let outgoing = zero;
  let review = 0;
  for (const row of rows) {
    const received = BigInt(row.incomingToman);
    const paid = BigInt(row.outgoingToman);
    incoming += received;
    outgoing += paid;
    review += row.reviewCount;
    if (received || paid) {
      const item = days.get(row.day) ?? { incoming: zero, outgoing: zero };
      item.incoming += received;
      item.outgoing += paid;
      days.set(row.day, item);
    }
    if (received) methods.set(row.method, (methods.get(row.method) ?? zero) + received);
  }
  return { incoming, outgoing, review, days, methods, net: incoming - outgoing };
}
