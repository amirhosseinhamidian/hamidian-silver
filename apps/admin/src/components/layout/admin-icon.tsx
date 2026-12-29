import type { ReactNode } from 'react';

import type { AdminNavigationIcon } from '@/lib/navigation/admin-navigation';
import { cn } from '@/lib/ui/cn';

export type AdminIconName =
  | AdminNavigationIcon
  | 'menu'
  | 'close'
  | 'chevron-left'
  | 'logout'
  | 'user'
  | 'pulse'
  | 'more'
  | 'clock'
  | 'chart'
  | 'pause'
  | 'play'
  | 'trash'
  | 'plus'
  | 'refresh'
  | 'layers'
  | 'gem'
  | 'dollar'
  | 'coins';

const iconPaths: Record<AdminIconName, ReactNode> = {
  plus: <path d="M12 5v14M5 12h14" />,
  refresh: (
    <path d="M20 4v5h-5M4 20v-5h5M4.8 9a8 8 0 0 1 13-3.1L20 9M4 15l2.2 3.1A8 8 0 0 0 19.2 15" />
  ),
  layers: <path d="m12 3 9 5-9 5-9-5 9-5ZM3 12l9 5 9-5M3 16l9 5 9-5" />,
  gem: <path d="M7 4h10l4 6-9 10-9-10 4-6ZM3 10h18M10 4l-2 6 4 10 4-10-2-6" />,
  dollar: <path d="M12 2v20m6-16h-8a3 3 0 0 0 0 6h4a3 3 0 0 1 0 6H6" />,
  coins: (
    <>
      <circle cx="9" cy="15" r="6" />
      <path d="M11 6a6 6 0 1 1 7 8M9 13v4m7-11v4" />
    </>
  ),
  chart: <path d="M3 3v18h18M7 15l4-5 4 2 5-6" />,
  pause: <path d="M9 5v14m6-14v14" />,
  play: <path d="m8 5 12 7-12 7V5Z" />,
  trash: <path d="M4 7h16M9 7V4h6v3m3 0-1 13H7L6 7m4 4v5m4-5v5" />,
  megaphone: (
    <>
      <path d="M4 10h4l11-5v14l-11-5H4v-4Zm4 4 2 6h3l-2-5M22 10v4" />
    </>
  ),
  calendar: (
    <>
      <rect x="4" y="5" width="16" height="16" rx="2" />
      <path d="M8 3v4m8-4v4M4 10h16m-11 4h2m2 0h2m-6 3h2" />
    </>
  ),
  clipboard: (
    <>
      <path d="M8 5H5v16h14V5h-3M8 4h8v4H8zM8 12h8m-8 4h6" />
    </>
  ),
  tracking: (
    <>
      <path d="M18 10c0 4.5-6 10-6 10s-6-5.5-6-10a6 6 0 0 1 12 0Z" />
      <circle cx="12" cy="10" r="2" />
    </>
  ),
  dashboard: (
    <>
      <rect x="3" y="3" width="7" height="7" rx="1.5" />
      <rect x="14" y="3" width="7" height="7" rx="1.5" />
      <rect x="3" y="14" width="7" height="7" rx="1.5" />
      <rect x="14" y="14" width="7" height="7" rx="1.5" />
    </>
  ),
  orders: (
    <>
      <path d="M6 4h12l1 17H5L6 4Z" />
      <path d="M9 7V5a3 3 0 0 1 6 0v2" />
    </>
  ),
  products: (
    <>
      <path d="m12 3 8 4.5v9L12 21l-8-4.5v-9L12 3Z" />
      <path d="m4.5 7.8 7.5 4.3 7.5-4.3M12 12v9" />
    </>
  ),
  inventory: (
    <>
      <path d="M4 8.5 12 4l8 4.5V20H4V8.5Z" />
      <path d="M8 20v-7h8v7M3 9l9-5 9 5" />
    </>
  ),
  plating: (
    <>
      <path d="M12 3c3.5 4.2 5.5 7 5.5 10a5.5 5.5 0 0 1-11 0c0-3 2-5.8 5.5-10Z" />
      <path d="M9 14.5c.6 1.3 1.6 2 3 2" />
    </>
  ),
  fulfillment: (
    <>
      <path d="M3 6h11v11H3V6Zm11 4h3l4 4v3h-7v-7Z" />
      <circle cx="7" cy="18" r="2" />
      <circle cx="17" cy="18" r="2" />
    </>
  ),
  alerts: (
    <>
      <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9Z" />
      <path d="M10 21h4" />
    </>
  ),
  finance: (
    <>
      <rect x="3" y="5" width="18" height="14" rx="2" />
      <path d="M3 9h18M7 15h3" />
    </>
  ),
  suppliers: (
    <>
      <circle cx="9" cy="8" r="3" />
      <path d="M3.5 20a5.5 5.5 0 0 1 11 0M16 7h5M18.5 4.5v5" />
    </>
  ),
  content: (
    <>
      <rect x="4" y="3" width="16" height="18" rx="2" />
      <path d="M8 8h8M8 12h8M8 16h5" />
    </>
  ),
  users: (
    <>
      <circle cx="9" cy="8" r="3" />
      <path d="M3.5 20a5.5 5.5 0 0 1 11 0M16 11a3 3 0 0 0 0-6M16 14c3 0 5 2 5 5" />
    </>
  ),
  settings: (
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1-2.8 2.8-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.6v.2h-4V21a1.7 1.7 0 0 0-1-1.6 1.7 1.7 0 0 0-1.9.3l-.1.1L4.2 17l.1-.1a1.7 1.7 0 0 0 .3-1.9A1.7 1.7 0 0 0 3 14H2.8v-4H3a1.7 1.7 0 0 0 1.6-1 1.7 1.7 0 0 0-.3-1.9L4.2 7 7 4.2l.1.1A1.7 1.7 0 0 0 9 4.6a1.7 1.7 0 0 0 1-1.6v-.2h4V3a1.7 1.7 0 0 0 1 1.6 1.7 1.7 0 0 0 1.9-.3l.1-.1L19.8 7l-.1.1a1.7 1.7 0 0 0-.3 1.9 1.7 1.7 0 0 0 1.6 1h.2v4H21a1.7 1.7 0 0 0-1.6 1Z" />
    </>
  ),
  audit: (
    <>
      <path d="M12 3 5 6v5c0 4.7 2.8 8.5 7 10 4.2-1.5 7-5.3 7-10V6l-7-3Z" />
      <path d="m9 12 2 2 4-4" />
    </>
  ),
  menu: <path d="M4 7h16M4 12h16M4 17h16" />,
  close: <path d="m6 6 12 12M18 6 6 18" />,
  'chevron-left': <path d="m15 18-6-6 6-6" />,
  logout: (
    <>
      <path d="M10 5H5v14h5M14 8l4 4-4 4M9 12h9" />
    </>
  ),
  user: (
    <>
      <circle cx="12" cy="8" r="4" />
      <path d="M4.5 21a7.5 7.5 0 0 1 15 0" />
    </>
  ),
  pulse: <path d="M3 12h4l2-6 4 12 2-6h6" />,
  clock: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </>
  ),
  gift: (
    <>
      <rect x="3" y="8" width="18" height="4" rx="1" />
      <path d="M5 12v9h14v-9M12 8v13M12 8H8a2.5 2.5 0 1 1 2.2-3.7L12 8Zm0 0h4a2.5 2.5 0 1 0-2.2-3.7L12 8Z" />
    </>
  ),
  more: (
    <>
      <circle cx="5" cy="12" r="1" fill="currentColor" stroke="none" />
      <circle cx="12" cy="12" r="1" fill="currentColor" stroke="none" />
      <circle cx="19" cy="12" r="1" fill="currentColor" stroke="none" />
    </>
  ),
};

export function AdminIcon({
  name,
  className,
}: Readonly<{ name: AdminIconName; className?: string }>) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cn('size-5', className)}
    >
      {iconPaths[name]}
    </svg>
  );
}
