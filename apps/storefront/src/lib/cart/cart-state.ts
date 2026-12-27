import { isStorefrontPlatingType, type StorefrontPlatingType } from '@/lib/plating/presentation';

export type CartPlatingType = StorefrontPlatingType;

export type CartVariantAttribute = Readonly<{
  name: string;
  value: string;
}>;

export type CartMediaSnapshot = Readonly<{
  url: string | null;
  mimeType: string;
  altText: string | null;
  width: number | null;
  height: number | null;
}>;

export type CartItem = Readonly<{
  key: string;
  variantId: string;
  productSlug: string;
  productName: string;
  variantLabel: string;
  media: CartMediaSnapshot | null;
  unitSalePriceToman: number;
  unitCompareAtPriceToman: number | null;
  platingType: CartPlatingType | null;
  unitPlatingPriceToman: number;
  platingLeadTimeDays: number;
  quantity: number;
  maxQuantity: number;
}>;

export type AddCartItemInput = Omit<CartItem, 'key'>;

const MAX_CART_LINES = 100;
const MAX_LINE_QUANTITY = 99;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isNonNegativeSafeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function isNullableString(value: unknown): value is string | null {
  return value === null || typeof value === 'string';
}

function isNullableNonNegativeSafeInteger(value: unknown): value is number | null {
  return value === null || isNonNegativeSafeInteger(value);
}

function normalizeMedia(value: unknown): CartMediaSnapshot | null | undefined {
  if (value === null) {
    return null;
  }

  if (
    !isRecord(value) ||
    !isNullableString(value.url) ||
    typeof value.mimeType !== 'string' ||
    !value.mimeType ||
    !isNullableString(value.altText) ||
    !isNullableNonNegativeSafeInteger(value.width) ||
    !isNullableNonNegativeSafeInteger(value.height)
  ) {
    return undefined;
  }

  return {
    url: value.url,
    mimeType: value.mimeType,
    altText: value.altText,
    width: value.width,
    height: value.height,
  };
}

function normalizePlatingType(value: unknown): CartPlatingType | null | undefined {
  if (value === null) {
    return null;
  }

  return isStorefrontPlatingType(value) ? value : undefined;
}

function normalizeStoredCartItem(value: unknown): CartItem | null {
  if (!isRecord(value)) {
    return null;
  }

  const media = normalizeMedia(value.media);
  const platingType = normalizePlatingType(value.platingType);
  const unitCompareAtPriceToman =
    value.unitCompareAtPriceToman === undefined ? null : value.unitCompareAtPriceToman;

  if (
    typeof value.variantId !== 'string' ||
    !value.variantId ||
    typeof value.productSlug !== 'string' ||
    !value.productSlug ||
    typeof value.productName !== 'string' ||
    !value.productName ||
    typeof value.variantLabel !== 'string' ||
    !value.variantLabel ||
    media === undefined ||
    platingType === undefined ||
    !isNonNegativeSafeInteger(value.unitSalePriceToman) ||
    !isNullableNonNegativeSafeInteger(unitCompareAtPriceToman) ||
    !isNonNegativeSafeInteger(value.unitPlatingPriceToman) ||
    !isNonNegativeSafeInteger(value.platingLeadTimeDays) ||
    !isNonNegativeSafeInteger(value.maxQuantity) ||
    value.maxQuantity < 1 ||
    value.maxQuantity > MAX_LINE_QUANTITY ||
    !isNonNegativeSafeInteger(value.quantity) ||
    value.quantity < 1 ||
    value.quantity > value.maxQuantity
  ) {
    return null;
  }

  return {
    key: cartItemKey(value.variantId, platingType),
    variantId: value.variantId,
    productSlug: value.productSlug,
    productName: value.productName,
    variantLabel: value.variantLabel,
    media,
    unitSalePriceToman: value.unitSalePriceToman,
    unitCompareAtPriceToman,
    platingType,
    unitPlatingPriceToman: value.unitPlatingPriceToman,
    platingLeadTimeDays: value.platingLeadTimeDays,
    quantity: value.quantity,
    maxQuantity: value.maxQuantity,
  };
}

export function cartItemKey(variantId: string, platingType: CartPlatingType | null): string {
  return `${variantId}:${platingType ?? 'NONE'}`;
}

export function addCartItem(
  items: readonly CartItem[],
  input: AddCartItemInput,
): readonly CartItem[] {
  const maxQuantity = Math.max(1, Math.min(MAX_LINE_QUANTITY, Math.trunc(input.maxQuantity)));
  const addedQuantity = Math.max(1, Math.min(maxQuantity, Math.trunc(input.quantity)));
  const key = cartItemKey(input.variantId, input.platingType);
  const existing = items.find((item) => item.key === key);
  const quantity = Math.min(maxQuantity, (existing?.quantity ?? 0) + addedQuantity);
  const nextItem: CartItem = {
    ...input,
    key,
    quantity,
    maxQuantity,
  };

  if (!existing) {
    return [...items, nextItem];
  }

  return items.map((item) => (item.key === key ? nextItem : item));
}

export function setCartItemQuantity(
  items: readonly CartItem[],
  key: string,
  quantity: number,
): readonly CartItem[] {
  if (quantity <= 0) {
    return removeCartItem(items, key);
  }

  return items.map((item) =>
    item.key === key
      ? {
          ...item,
          quantity: Math.min(item.maxQuantity, Math.max(1, Math.trunc(quantity))),
        }
      : item,
  );
}

export function removeCartItem(items: readonly CartItem[], key: string): readonly CartItem[] {
  return items.filter((item) => item.key !== key);
}

export function getCartItemCount(items: readonly CartItem[]): number {
  return items.reduce((total, item) => total + item.quantity, 0);
}

export function getCartSubtotalToman(items: readonly CartItem[]): number {
  return items.reduce(
    (total, item) => total + (item.unitSalePriceToman + item.unitPlatingPriceToman) * item.quantity,
    0,
  );
}

export function serializeCart(items: readonly CartItem[]): string {
  return JSON.stringify(items);
}

function readStoredItems(value: unknown): readonly CartItem[] {
  return Array.isArray(value)
    ? value
        .slice(0, MAX_CART_LINES)
        .map(normalizeStoredCartItem)
        .filter((item): item is CartItem => item !== null)
        .reduce<readonly CartItem[]>((items, item) => addCartItem(items, item), [])
    : [];
}

export function serializeCartLists(
  active: readonly CartItem[],
  later: readonly CartItem[],
): string {
  return later.length
    ? JSON.stringify([...active, { savedForLater: later }])
    : serializeCart(active);
}

export function deserializeCartLists(serialized: string | null) {
  try {
    const saved: unknown = JSON.parse(serialized ?? 'null');
    const tail: unknown = Array.isArray(saved) ? saved.at(-1) : null;
    return {
      active: readStoredItems(saved),
      later: readStoredItems(isRecord(tail) ? tail.savedForLater : null),
    };
  } catch {
    return { active: [], later: [] } as const;
  }
}

export function deserializeCart(serialized: string | null): readonly CartItem[] {
  return deserializeCartLists(serialized).active;
}
