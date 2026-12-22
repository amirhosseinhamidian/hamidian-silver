'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useSyncExternalStore } from 'react';

import { SidebarMarketRates } from '@/components/market-rates/market-rates';
import { AdminIcon } from '@/components/layout/admin-icon';
import { sidebarOccasionsForDate } from '@/lib/presentation/sidebar-occasions';

const timeZone = 'Asia/Tehran';
const minute = 60_000;
const dateTime = new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
  timeZone,
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});
function currentMinute() {
  return Math.floor(Date.now() / minute) * minute;
}

function serverMinute() {
  return null;
}

function subscribeToMinute(onChange: () => void) {
  let timer: number;

  function schedule() {
    timer = window.setTimeout(refresh, minute - (Date.now() % minute));
  }

  function refresh() {
    window.clearTimeout(timer);
    onChange();
    schedule();
  }

  schedule();
  document.addEventListener('visibilitychange', refresh);
  return () => {
    window.clearTimeout(timer);
    document.removeEventListener('visibilitychange', refresh);
  };
}

export function AdminSidebarBrand({ onNavigate }: Readonly<{ onNavigate?: () => void }>) {
  const now = useSyncExternalStore(subscribeToMinute, currentMinute, serverMinute);
  const date = now === null ? null : new Date(now);
  const parts =
    date &&
    Object.fromEntries(dateTime.formatToParts(date).map(({ type, value }) => [type, value]));
  const occasions = date ? sidebarOccasionsForDate(date) : [];

  return (
    <div className="grid justify-items-center gap-3 text-center">
      <Link
        href="/"
        onClick={onNavigate}
        aria-label="داشبورد مدیریت گالری حمیدیان"
        className="grid justify-items-center rounded-lg px-1 outline-none focus-visible:shadow-[var(--admin-focus-ring)]"
      >
        <Image
          src="/brand/hamidian-signature-white.png"
          alt=""
          width={480}
          height={270}
          unoptimized
          className="h-auto w-32"
        />
        <span lang="en" dir="ltr" className="grid gap-1">
          <span className="font-serif text-2xl leading-none text-white">Hamidian Gallery</span>
          <span className="text-[0.6rem] font-semibold tracking-[0.18em] text-amber-100">
            SILVER JEWELRY
          </span>
        </span>
      </Link>
      <div className="grid min-h-6 justify-items-center gap-1.5">
        {date && parts && (
          <span className="flex items-center justify-center gap-1.5 text-xs leading-6 text-slate-200">
            <AdminIcon name="clock" className="size-3.5 shrink-0 text-slate-300" />
            <time dateTime={date.toISOString()}>
              {parts.weekday} {parts.day} {parts.month} {parts.year}
              <span aria-hidden="true" className="mx-1 text-slate-400">
                ·
              </span>
              <bdi dir="ltr" className="tabular-nums">
                {parts.hour}:{parts.minute}
              </bdi>
            </time>
          </span>
        )}
        <SidebarMarketRates onNavigate={onNavigate} />
        {occasions.length > 0 && (
          <section
            aria-label="مناسبت‌های امروز"
            tabIndex={occasions.length > 1 ? 0 : undefined}
            className="grid max-h-[min(12rem,35dvh)] w-full gap-1.5 overflow-y-auto overscroll-contain rounded-lg focus-visible:shadow-[var(--admin-focus-ring)]"
          >
            {occasions.map(({ title, description }) => (
              <div key={title} className="min-w-0 rounded-lg bg-white/10 px-2 py-1.5">
                <p className="text-xs font-bold leading-5 text-amber-100">{title}</p>
                <p className="text-[0.7rem] leading-[1.15rem] text-slate-200">{description}</p>
              </div>
            ))}
          </section>
        )}
      </div>
    </div>
  );
}
