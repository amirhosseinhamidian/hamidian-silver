'use client';

import { AccountHeaderAction } from '@/components/auth/auth-modal';
import { CartHeaderLink } from '@/components/cart/cart-header-link';
import { useStorefrontBottomNavPath } from '@/components/layout/storefront-bottom-nav';
import { WishlistHeaderLink } from '@/components/wishlist/wishlist-header-link';

export function StorefrontMobileUtility({ authenticated }: { authenticated: boolean }) {
  const bottomNavPath = useStorefrontBottomNavPath();

  return (
    <>
      <AccountHeaderAction authenticated={authenticated} hideTrigger={Boolean(bottomNavPath)} />
      <WishlistHeaderLink />
      {!bottomNavPath && <CartHeaderLink />}
    </>
  );
}
