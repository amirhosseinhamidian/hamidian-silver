import type { CartItem } from './cart-state';

export type ReconciledCart = Readonly<{
  items: readonly CartItem[];
  removed: number;
  unavailable: boolean;
}>;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;
const isText = (value: unknown): value is string => typeof value === 'string' && value.length > 0;
const isCount = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;

export function reconcileCartReview(
  snapshot: readonly CartItem[],
  payload: unknown,
): ReconciledCart | null {
  if (
    !isRecord(payload) ||
    !Array.isArray(payload.lines) ||
    payload.lines.length !== snapshot.length
  )
    return null;

  const items: CartItem[] = [];
  let removed = 0;
  let unavailable = false;
  let changed = false;
  for (const [index, item] of snapshot.entries()) {
    const line: unknown = payload.lines[index];
    if (line === null) {
      removed++;
      changed = true;
      continue;
    }
    if (
      !isRecord(line) ||
      typeof line.variantId !== 'string' ||
      line.variantId.toLowerCase() !== item.variantId.toLowerCase() ||
      line.platingType !== item.platingType ||
      !isText(line.productSlug) ||
      !isText(line.productName) ||
      !isText(line.variantLabel) ||
      !isCount(line.unitSalePriceToman) ||
      (line.unitCompareAtPriceToman !== null && !isCount(line.unitCompareAtPriceToman)) ||
      !isCount(line.unitPlatingPriceToman) ||
      !isCount(line.platingLeadTimeDays) ||
      !isCount(line.quantity) ||
      !isCount(line.maxQuantity) ||
      line.maxQuantity > 99 ||
      line.quantity !== Math.min(item.quantity, line.maxQuantity)
    )
      return null;

    unavailable ||= line.quantity === 0;
    const updates = {
      productSlug: line.productSlug,
      productName: line.productName,
      variantLabel: line.variantLabel,
      unitSalePriceToman: line.unitSalePriceToman,
      unitCompareAtPriceToman: line.unitCompareAtPriceToman,
      unitPlatingPriceToman: line.unitPlatingPriceToman,
      platingLeadTimeDays: line.platingLeadTimeDays,
      quantity: line.quantity || item.quantity,
      maxQuantity: line.maxQuantity || item.maxQuantity,
    };
    const itemChanged = Object.entries(updates).some(
      ([key, value]) => item[key as keyof typeof updates] !== value,
    );
    changed ||= itemChanged;
    items.push(itemChanged ? { ...item, ...updates } : item);
  }
  return { items: changed ? items : snapshot, removed, unavailable };
}
