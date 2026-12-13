const MINUTE_MS = 60_000;
const RETRY_DELAYS_MINUTES = [3, 5, 12, 25, 60, 180] as const;

export function firstGatewayInquiryAt(now: Date): Date {
  return new Date(now.getTime() + RETRY_DELAYS_MINUTES[0] * MINUTE_MS);
}

export function nextGatewayInquiryAt(now: Date, attempts: number): Date | null {
  const delay = RETRY_DELAYS_MINUTES[attempts];
  return delay === undefined ? null : new Date(now.getTime() + delay * MINUTE_MS);
}
