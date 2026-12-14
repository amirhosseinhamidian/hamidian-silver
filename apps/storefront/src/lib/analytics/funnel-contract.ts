import type { components } from '@hamidian/contracts';
import { isStorefrontPlatingType, type StorefrontPlatingType } from '@/lib/plating/presentation';

export const FUNNEL_EVENT_VERSION = 1;
export type GiftMeasurement = components['schemas']['GiftMeasurementDto'];
export type GiftStage =
  | 'gift_entry_view'
  | 'gift_entry_click'
  | 'gift_entry'
  | 'gift_start'
  | 'gift_step_view'
  | 'gift_step_done'
  | 'gift_results'
  | 'gift_edit';

export type ComplementPlacement = 'product_complements' | 'cart_complements' | 'added_complements';

export function isComplementPlacement(value: unknown): value is ComplementPlacement {
  return (
    value === 'product_complements' || value === 'cart_complements' || value === 'added_complements'
  );
}

export type FunnelItem = Readonly<{
  productId: string;
  variantId?: string;
  platingType?: StorefrontPlatingType;
  complementPlacement?: ComplementPlacement;
  quantity?: number;
}>;

export type CatalogList =
  | 'catalog'
  | 'search'
  | 'category'
  | 'brand'
  | 'product_recommendations'
  | 'cart_recommendations'
  | 'campaign_recommendations'
  | 'gift_finder'
  | ComplementPlacement;

type CatalogEvent = Readonly<{
  name: 'view_item_list' | 'select_item';
  list: CatalogList;
  items: readonly FunnelItem[];
  gift?: GiftMeasurement;
}>;

type CartEvent = Readonly<{
  name: 'view_item' | 'add_to_cart' | 'begin_checkout';
  items: readonly FunnelItem[];
}>;

export type OrderFunnelEvent = Readonly<{
  orderId: string;
  occurredAt: string;
}> &
  (
    | Readonly<{ name: 'order_submitted' | 'purchase_confirmed'; items: readonly FunnelItem[] }>
    | Readonly<{ name: 'cancellation' }>
    | Readonly<{ name: 'refund_adjustment'; refundId: string; amountToman: number }>
  );

type GiftGuideEvent = Readonly<{ name: GiftStage; gift: GiftMeasurement }>;

export type FunnelEventInput = CatalogEvent | CartEvent | OrderFunnelEvent | GiftGuideEvent;

export type FunnelEvent = Readonly<{
  version: typeof FUNNEL_EVENT_VERSION;
  eventId: string;
  sessionId: string;
  occurredAt: string;
  campaignId?: string;
}> &
  FunnelEventInput;

const IDENTIFIER = new RegExp('^[\\p{L}\\p{N}_-]{1,100}$', 'u');

function isIdentifier(value: string): boolean {
  return typeof value === 'string' && IDENTIFIER.test(value);
}

function projectGift(input: GiftMeasurement): GiftMeasurement {
  const {
    version,
    list,
    entrySource,
    preset,
    step,
    empty,
    recipient,
    occasion,
    budgetBand,
    selectedProductId,
  } = input;
  return {
    version,
    list,
    entrySource,
    preset,
    step,
    empty,
    recipient,
    occasion,
    budgetBand,
    selectedProductId,
    categoryIds: input.categoryIds?.slice(0, 16),
    styles: input.styles?.slice(0, 16),
  };
}

export function projectFunnelEvent(input: FunnelEventInput): FunnelEventInput | null {
  if ('gift' in input && !('items' in input))
    return { name: input.name, gift: projectGift(input.gift) };
  const items =
    'items' in input
      ? input.items
          .slice(0, 100)
          .filter(({ productId }) => isIdentifier(productId))
          .map(({ productId, variantId, platingType, quantity, complementPlacement }) => ({
            productId,
            ...(variantId && isIdentifier(variantId) ? { variantId } : {}),
            ...(isStorefrontPlatingType(platingType) ? { platingType } : {}),
            ...(input.name === 'add_to_cart' && isComplementPlacement(complementPlacement)
              ? { complementPlacement }
              : {}),
            ...(quantity !== undefined && Number.isSafeInteger(quantity) && quantity > 0
              ? { quantity }
              : {}),
          }))
      : [];

  if (!('orderId' in input)) {
    if (items.length === 0) return null;
    return 'list' in input
      ? {
          name: input.name,
          list: input.list,
          items,
          ...(input.gift && { gift: projectGift(input.gift) }),
        }
      : { name: input.name, items };
  }

  if (!isIdentifier(input.orderId) || !Number.isFinite(Date.parse(input.occurredAt))) return null;
  const order = { orderId: input.orderId, occurredAt: input.occurredAt };
  switch (input.name) {
    case 'order_submitted':
    case 'purchase_confirmed':
      return { ...order, name: input.name, items };
    case 'cancellation':
      return { ...order, name: input.name };
    case 'refund_adjustment':
      return isIdentifier(input.refundId) &&
        Number.isSafeInteger(input.amountToman) &&
        input.amountToman > 0
        ? { ...order, name: input.name, refundId: input.refundId, amountToman: input.amountToman }
        : null;
  }
}
