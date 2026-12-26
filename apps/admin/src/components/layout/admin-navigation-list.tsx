import Link from 'next/link';
import { useId } from 'react';

import { AdminIcon } from '@/components/layout/admin-icon';
import {
  findAdminNavigationItem,
  type AdminNavigationGroup,
} from '@/lib/navigation/admin-navigation';
import { cn } from '@/lib/ui/cn';

type AdminNavigationListProps = Readonly<{
  groups: readonly AdminNavigationGroup[];
  pathname: string;
  onNavigate?: () => void;
}>;

export function AdminNavigationList({ groups, pathname, onNavigate }: AdminNavigationListProps) {
  const id = useId();
  const current = findAdminNavigationItem(pathname, groups);

  return (
    <nav aria-label="ناوبری اصلی پنل" className="space-y-1.5">
      {groups.map((group) => {
        const first = group.items[0];
        if (!first) return null;
        const activeGroup = group.items.some(({ id }) => id === current?.id);
        const headingId = id + '-' + group.id;
        return (
          <details key={group.id + ':' + activeGroup} open={activeGroup} className="group/nav">
            <summary
              id={headingId}
              className={cn(
                'flex min-h-11 cursor-pointer list-none items-center gap-2.5 rounded-lg px-3 text-sm font-bold transition-colors focus-visible:outline-slate-300 [&::-webkit-details-marker]:hidden',
                activeGroup
                  ? 'bg-white/10 text-white hover:bg-white/15'
                  : 'text-slate-200 hover:bg-white/10 hover:text-white',
              )}
            >
              <AdminIcon
                name={group.icon ?? (group.id === 'customer-club' ? 'gift' : first.icon)}
                className="size-[1.15rem] shrink-0"
              />
              <span className="min-w-0 flex-1">{group.label}</span>
              <AdminIcon
                name="chevron-left"
                className="size-3.5 shrink-0 transition-transform group-open/nav:-rotate-90 motion-reduce:transition-none"
              />
            </summary>
            <ul
              aria-labelledby={headingId}
              className="ms-3 mt-1.5 space-y-1 border-s border-white/15 ps-2"
            >
              {group.items.map((item) => {
                const active = item.id === current?.id;
                return (
                  <li key={item.id}>
                    <Link
                      href={item.href}
                      aria-current={active ? 'page' : undefined}
                      title={item.description}
                      onClick={onNavigate}
                      className={cn(
                        'flex min-h-10 items-center gap-2.5 rounded-lg px-2.5 text-sm leading-5 transition-colors focus-visible:outline-slate-300',
                        active
                          ? 'bg-[var(--admin-color-primary)] font-bold !text-white hover:bg-[var(--admin-color-primary-hover)]'
                          : 'font-medium !text-slate-300 hover:bg-white/10 hover:!text-white',
                      )}
                    >
                      <AdminIcon name={item.icon} className="size-4 shrink-0" />
                      <span className="min-w-0">{item.label}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </details>
        );
      })}
    </nav>
  );
}
