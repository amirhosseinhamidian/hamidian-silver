'use client';

import { useSyncExternalStore } from 'react';

import {
  deserializeWishlist,
  isWishlistItem,
  reconcileWishlistReview,
  serializeWishlist,
  toggleWishlistItem,
  type WishlistItem,
} from '@/lib/wishlist/wishlist-state';

const WISHLIST_STORAGE_KEY = 'hamidian-storefront-wishlist-v1';
const EMPTY_WISHLIST: readonly WishlistItem[] = [];

let wishlistItems: readonly WishlistItem[] = EMPTY_WISHLIST;
let initialized = false;
let reviewStatus: 'ready' | 'checking' | 'failed' = 'ready';
let pendingReview: { controller: AbortController; snapshot: readonly WishlistItem[] } | null = null;
let observedStorage: string | null | undefined;
const listeners = new Set<() => void>();

function emitChange() {
  listeners.forEach((listener) => listener());
}

function initializeWishlistStore() {
  if (initialized || typeof window === 'undefined') {
    return;
  }

  initialized = true;

  try {
    observedStorage = window.localStorage.getItem(WISHLIST_STORAGE_KEY);
    wishlistItems = deserializeWishlist(observedStorage);
  } catch {
    wishlistItems = EMPTY_WISHLIST;
  }

  window.addEventListener('storage', (event) => {
    if (event.key !== WISHLIST_STORAGE_KEY) {
      return;
    }

    observedStorage = event.newValue;
    wishlistItems = deserializeWishlist(event.newValue);
    reviewWishlist();
  });
  window.addEventListener('focus', reviewWishlist);
  if (wishlistItems.length) reviewWishlist();
}

function persistWishlist(nextItems: readonly WishlistItem[]) {
  wishlistItems = nextItems;

  try {
    const stored = serializeWishlist(nextItems);
    window.localStorage.setItem(WISHLIST_STORAGE_KEY, stored);
    observedStorage = stored;
  } catch {
    observedStorage = undefined;
    // Keep wishlist interactions usable when browser storage is unavailable.
  }

  emitChange();
}

function reviewWishlist() {
  if (pendingReview?.snapshot === wishlistItems) return;
  pendingReview?.controller.abort();
  pendingReview = null;
  if (wishlistItems.length === 0) {
    reviewStatus = 'ready';
    emitChange();
    return;
  }
  const snapshot = wishlistItems;
  const controller = new AbortController();
  pendingReview = { controller, snapshot };
  reviewStatus = 'checking';
  emitChange();
  void fetch('/api/catalog/wishlist-review', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ productIds: snapshot.map(({ productId }) => productId) }),
    signal: controller.signal,
  })
    .then(async (response) => {
      const reviewed = response.ok
        ? reconcileWishlistReview(snapshot, await response.json())
        : null;
      if (controller.signal.aborted || wishlistItems !== snapshot) return;
      if (!reviewed) throw new Error('Invalid wishlist review.');
      if (observedStorage !== undefined) {
        try {
          const stored = window.localStorage.getItem(WISHLIST_STORAGE_KEY);
          if (stored !== observedStorage) {
            observedStorage = stored;
            wishlistItems = deserializeWishlist(stored);
            reviewWishlist();
            return;
          }
        } catch {
          observedStorage = undefined;
        }
      }
      reviewStatus = 'ready';
      if (serializeWishlist(reviewed) !== serializeWishlist(snapshot)) persistWishlist(reviewed);
      else emitChange();
    })
    .catch(() => {
      if (controller.signal.aborted || wishlistItems !== snapshot) return;
      reviewStatus = 'failed';
      emitChange();
    })
    .finally(() => {
      if (pendingReview?.controller === controller) pendingReview = null;
    });
}

function subscribe(listener: () => void) {
  initializeWishlistStore();
  listeners.add(listener);

  return () => listeners.delete(listener);
}

function getSnapshot() {
  return wishlistItems;
}

function getServerSnapshot() {
  return EMPTY_WISHLIST;
}

export function useWishlist() {
  const items = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  const status = useSyncExternalStore(
    subscribe,
    () => reviewStatus,
    () => 'ready' as const,
  );

  return {
    items,
    status,
    retryReview: reviewWishlist,
    hasItem: (productId: string) => isWishlistItem(items, productId),
    toggleItem: (item: WishlistItem) => {
      initializeWishlistStore();
      persistWishlist(toggleWishlistItem(wishlistItems, item));
      reviewWishlist();
    },
  };
}
