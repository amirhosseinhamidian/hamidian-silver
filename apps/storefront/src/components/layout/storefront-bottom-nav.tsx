'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { FiGift, FiGrid, FiHome, FiShoppingBag, FiUser } from 'react-icons/fi';
import { useCart } from '@/lib/cart/cart-store';

const links = [
  { label: 'خانه', href: '/', icon: FiHome, match: /^\/$/ },
  {
    label: 'فروشگاه',
    href: '/products',
    icon: FiGrid,
    match: /^\/(products|categories|brands|countries|campaigns)(\/|$)/,
  },
  { label: 'هدیه‌یاب', href: '/gift-finder', icon: FiGift, match: /^\/gift-finder(\/|$)/ },
  { label: 'سبد خرید', href: '/cart', icon: FiShoppingBag, match: /^\/cart(\/|$)/ },
  { label: 'حساب من', href: '/account', icon: FiUser, match: /^\/account(\/|$)/ },
] as const;
const number = new Intl.NumberFormat('fa-IR');

export function useStorefrontBottomNavPath() {
  const path = usePathname();
  return path && !/^\/(cart|checkout|payment)(\/|$)/.test(path) && !/^\/products\/[^/]/.test(path)
    ? path
    : null;
}

export function StorefrontBottomNav() {
  const path = useStorefrontBottomNavPath();
  const { itemCount } = useCart();
  if (!path) return null;

  return (
    <div className="h-[var(--sf-bottom-nav-height)] shrink-0 lg:hidden">
      <nav
        dir="rtl"
        aria-label="ناوبری پایین فروشگاه"
        data-storefront-bottom-nav=""
        className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-[var(--sf-color-border)] bg-[var(--sf-color-canvas)] px-[max(0.25rem,env(safe-area-inset-left),env(safe-area-inset-right))] pb-[env(safe-area-inset-bottom)]"
      >
        {links.map(({ label, href, icon: Icon, match }) => {
          const current = match.test(path);
          const count = href === '/cart' && itemCount > 0;
          return (
            <Link
              key={href}
              href={href}
              aria-current={current ? 'page' : undefined}
              aria-label={count ? `${label}، ${number.format(itemCount)} کالا` : undefined}
              className="flex min-h-[3.75rem] min-w-0 flex-col items-center justify-center gap-1 px-0.5 text-center text-xs leading-tight text-[var(--sf-color-muted)] aria-[current=page]:bg-[var(--sf-color-surface)] aria-[current=page]:font-semibold aria-[current=page]:text-[var(--sf-color-ink)] focus-visible:-outline-offset-2"
            >
              <span className="relative">
                <Icon aria-hidden="true" size={20} />
                {count && (
                  <span
                    className="absolute -end-3 -top-1.5 min-w-4 rounded-full bg-[var(--sf-color-ink)] px-0.5 text-center text-[10px] leading-4 text-[var(--sf-color-canvas)]"
                    aria-hidden="true"
                  >
                    {itemCount > 99 ? '+۹۹' : number.format(itemCount)}
                  </span>
                )}
              </span>
              <span>{label}</span>
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
