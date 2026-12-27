'use client';

import { useSyncExternalStore } from 'react';
import { AUTHENTICATION_ENDED_EVENT } from '@/lib/auth/events';
import type { SavedCartVersion } from './cart-recovery';

import {
  addCartItem,
  cartItemKey,
  deserializeCartLists,
  getCartItemCount,
  getCartSubtotalToman,
  removeCartItem,
  serializeCartLists,
  setCartItemQuantity,
  type AddCartItemInput,
  type CartItem,
} from '@/lib/cart/cart-state';
import type { ReconciledCart } from './cart-review';

const CART_STORAGE_KEY = 'hamidian-storefront-cart-v1';
const RECOVERY_STORAGE_KEY = 'hamidian-storefront-recovered-cart-v1';
const EMPTY_CART: readonly CartItem[] = [];

let cartItems: readonly CartItem[] = EMPTY_CART;
let laterItems: readonly CartItem[] = EMPTY_CART;
let recoveredCartVersion: SavedCartVersion | null = null;
let initialized = false;
let observedCartStorage: string | null | undefined;

const listeners = new Set<() => void>();

function emitChange() {
  listeners.forEach((listener) => listener());
}

function readCartLists(serialized: string | null) {
  const { active, later } = deserializeCartLists(serialized);
  cartItems = active;
  laterItems = later;
}

function initializeCartStore() {
  if (initialized || typeof window === 'undefined') {
    return;
  }

  initialized = true;

  try {
    observedCartStorage = window.localStorage.getItem(CART_STORAGE_KEY);
    readCartLists(observedCartStorage);
    recoveredCartVersion = readRecoveredCartVersion();
  } catch {
    cartItems = EMPTY_CART;
  }

  window.addEventListener('storage', (event) => {
    if (event.key === CART_STORAGE_KEY) {
      observedCartStorage = event.newValue;
      readCartLists(event.newValue);
    } else if (event.key !== RECOVERY_STORAGE_KEY) return;
    recoveredCartVersion = readRecoveredCartVersion();
    emitChange();
  });
  window.addEventListener(AUTHENTICATION_ENDED_EVENT, () => {
    if (recoveredCartVersion) clearCart();
  });
}

function persistCart(nextItems: readonly CartItem[], nextLater = laterItems) {
  cartItems = nextItems;
  laterItems = nextLater;
  if (!nextItems.length) recoveredCartVersion = null;

  try {
    const stored = serializeCartLists(nextItems, nextLater);
    window.localStorage.setItem(CART_STORAGE_KEY, stored);
    observedCartStorage = stored;
    if (!nextItems.length) window.localStorage.removeItem(RECOVERY_STORAGE_KEY);
  } catch {
    observedCartStorage = undefined;
    // Keep the in-memory cart usable when storage is blocked or full.
  }

  emitChange();
}

export function applyCartReview(snapshot: readonly CartItem[], review: ReconciledCart) {
  if (cartItems !== snapshot) return false;
  if (observedCartStorage !== undefined) {
    try {
      const stored = window.localStorage.getItem(CART_STORAGE_KEY);
      if (stored !== observedCartStorage) {
        observedCartStorage = stored;
        readCartLists(stored);
        recoveredCartVersion = readRecoveredCartVersion();
        emitChange();
        return false;
      }
    } catch {
      observedCartStorage = undefined;
    }
  }
  if (review.items !== snapshot) persistCart(review.items);
  return true;
}

function readRecoveredCartVersion(): SavedCartVersion | null {
  try {
    const value = JSON.parse(
      window.localStorage.getItem(RECOVERY_STORAGE_KEY) ?? 'null',
    ) as SavedCartVersion | null;
    return value &&
      typeof value.cartId === 'string' &&
      Number.isSafeInteger(value.revision) &&
      value.revision > 0
      ? value
      : null;
  } catch {
    return null;
  }
}

export function restoreCart(items: readonly AddCartItemInput[], version: SavedCartVersion) {
  syncCartStorage();
  recoveredCartVersion = version;
  try {
    window.localStorage.setItem(RECOVERY_STORAGE_KEY, JSON.stringify(version));
  } catch {
    // The current tab can still continue with the restored products.
  }
  persistCart(items.reduce<readonly CartItem[]>((result, item) => addCartItem(result, item), []));
}

function subscribe(listener: () => void) {
  initializeCartStore();
  listeners.add(listener);

  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot() {
  return cartItems;
}

function getServerSnapshot() {
  return EMPTY_CART;
}

function addItem(input: AddCartItemInput) {
  syncCartStorage();
  const key = cartItemKey(input.variantId, input.platingType);
  const before = cartItems.find((item) => item.key === key)?.quantity ?? 0;
  const next = addCartItem(cartItems, input);
  const after = next.find((item) => item.key === key)?.quantity ?? 0;
  persistCart(next);
  return Math.max(0, after - before);
}

function setQuantity(key: string, quantity: number) {
  syncCartStorage();
  persistCart(setCartItemQuantity(cartItems, key, quantity));
}

function removeItem(key: string) {
  syncCartStorage();
  persistCart(removeCartItem(cartItems, key));
}

function syncCartStorage() {
  initializeCartStore();
  if (observedCartStorage === undefined) return;
  try {
    const stored = window.localStorage.getItem(CART_STORAGE_KEY);
    if (stored === observedCartStorage) return;
    observedCartStorage = stored;
    readCartLists(stored);
    recoveredCartVersion = readRecoveredCartVersion();
    emitChange();
  } catch {
    observedCartStorage = undefined;
  }
}

function saveForLater(key: string) {
  syncCartStorage();
  const item = cartItems.find((line) => line.key === key);
  if (!item || (laterItems.length >= 100 && !laterItems.some((line) => line.key === key)))
    return false;
  const previous = laterItems.find((line) => line.key === key);
  const quantity = (previous?.quantity ?? 0) + item.quantity;
  if (quantity > 99) return false;
  const replacement = { ...item, quantity, maxQuantity: Math.max(item.maxQuantity, quantity) };
  persistCart(removeCartItem(cartItems, key), [...removeCartItem(laterItems, key), replacement]);
  return true;
}

function restoreLaterItem(savedItem: CartItem, reviewedItem: CartItem) {
  syncCartStorage();
  const currentSaved = laterItems.find((line) => line.key === savedItem.key);
  if (currentSaved?.quantity !== savedItem.quantity || reviewedItem.key !== savedItem.key) return 0;
  const active = cartItems.find((line) => line.key === savedItem.key);
  if (!active && cartItems.length >= 100) return 0;
  const quantity = Math.min(
    reviewedItem.quantity,
    reviewedItem.maxQuantity - (active?.quantity ?? 0),
  );
  if (quantity <= 0) return 0;

  const remaining = savedItem.quantity - quantity;
  const nextLater = removeCartItem(laterItems, savedItem.key);
  persistCart(
    addCartItem(cartItems, { ...reviewedItem, quantity }),
    remaining > 0 ? [...nextLater, { ...currentSaved, quantity: remaining }] : nextLater,
  );
  return quantity;
}

function clearCart() {
  syncCartStorage();
  persistCart(EMPTY_CART);
}

export function useCart() {
  const items = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  const savedForLater = useSyncExternalStore(subscribe, () => laterItems, getServerSnapshot);
  const recoveredCart = useSyncExternalStore(
    subscribe,
    () => recoveredCartVersion,
    () => null,
  );

  return {
    items,
    recoveredCart,
    savedForLater,
    saveForLater,
    restoreLaterItem,
    itemCount: getCartItemCount(items),
    subtotalToman: getCartSubtotalToman(items),
    addItem,
    setQuantity,
    removeItem,
    clearCart,
  };
}
