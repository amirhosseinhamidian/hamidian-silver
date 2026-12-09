import type { FunnelItem, GiftMeasurement, GiftStage } from './funnel-contract';
import { trackFunnelEvent } from './funnel-tracker';

export type GiftEntryContext = Pick<GiftMeasurement, 'entrySource' | 'preset'>;

export function trackGiftEvent(
  name: GiftStage,
  entry: GiftEntryContext,
  detail?: Omit<GiftMeasurement, 'version' | keyof GiftEntryContext>,
) {
  void trackFunnelEvent({ name, gift: { version: 1, ...entry, ...detail } });
}

export function trackGiftProducts(
  name: 'view_item_list' | 'select_item',
  entry: GiftEntryContext,
  items: readonly FunnelItem[],
  selectedProductId?: string,
) {
  void trackFunnelEvent({
    name,
    list: 'gift_finder',
    items,
    gift: { version: 1, list: 'gift_finder', ...entry, selectedProductId },
  });
}

export function measuredGiftBudget(maximum?: number): GiftMeasurement['budgetBand'] {
  if (maximum === undefined) return 'open';
  if (maximum < 3_000_000) return 'under-3m';
  if (maximum < 5_000_000) return '3m-to-5m';
  if (maximum < 10_000_000) return '5m-to-10m';
  return 'over-10m';
}
