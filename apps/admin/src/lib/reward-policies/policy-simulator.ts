import type { components } from '@hamidian/contracts';

export type Mode = 'basket' | 'history';
export type PolicyDecision = 'RECOMMEND' | 'HOLD' | 'REJECT';

export const policyDecisions = {
  RECOMMEND: 'پیشنهاد انتشار',
  HOLD: 'نیازمند بررسی',
  REJECT: 'رد سناریو',
} satisfies Record<PolicyDecision, string>;

export type PolicyBasketQuote = components['schemas']['PolicyBasketQuoteDto'];
export type PolicyBasketResult = components['schemas']['PolicyBasketResultDto'];

export type PolicyHistoryResult = {
  version: number;
  pendingOnly: boolean;
  scannedOrders: number;
  evaluatedOrders: number;
  withoutEvidence: number;
  truncated: boolean;
  recordedRewardToman: number;
  estimatedRewardToman: number;
  limitedOrders: number;
  fingerprint: string;
  reviewId: string | null;
};

export type PolicyReviewList = {
  page: number;
  hasMore: boolean;
  items: Array<{
    id: string;
    mode: 'BASKET' | 'HISTORY';
    decision: PolicyDecision;
    createdAt: string;
    input: Record<string, unknown>;
    result: Record<string, unknown>;
  }>;
};

export function asObject(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

export function parsePolicyResult(mode: Mode, value: unknown) {
  const result = asObject(value);
  if (!result) return null;
  if (mode === 'basket') {
    const isQuote = (quote: Record<string, unknown> | null) =>
      quote !== null &&
      Array.isArray(quote.items) &&
      asObject(quote.reward) &&
      Array.isArray(quote.warnings);
    if (
      !isQuote(result) ||
      (result.comparison !== undefined && !isQuote(asObject(result.comparison)))
    )
      return null;
  } else if (typeof result.fingerprint !== 'string' || typeof result.evaluatedOrders !== 'number') {
    return null;
  }
  return result as unknown as PolicyBasketResult | PolicyHistoryResult;
}
