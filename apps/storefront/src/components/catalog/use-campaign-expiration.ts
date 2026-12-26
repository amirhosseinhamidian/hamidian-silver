'use client';

import { useMemo, useSyncExternalStore } from 'react';

const deadlines = new Map<number, Set<() => void>>();
let timer: number | undefined;

function expired(deadline: number) {
  return !Number.isFinite(deadline) || deadline <= Date.now();
}

function schedule() {
  window.clearTimeout(timer);
  let nearest = Infinity;
  for (const [deadline, listeners] of deadlines) {
    if (expired(deadline)) listeners.forEach((notify) => notify());
    else if (deadline < nearest) nearest = deadline;
  }
  if (Number.isFinite(nearest))
    timer = window.setTimeout(schedule, Math.min(2_147_483_647, Math.max(0, nearest - Date.now())));
}

function watch(deadline: number, notify: () => void) {
  if (expired(deadline)) return () => {};
  if (!deadlines.size) {
    window.addEventListener('pageshow', schedule);
    document.addEventListener('visibilitychange', schedule);
  }
  const listeners = deadlines.get(deadline) ?? new Set();
  listeners.add(notify);
  deadlines.set(deadline, listeners);
  schedule();
  return () => {
    listeners.delete(notify);
    if (!listeners.size) deadlines.delete(deadline);
    schedule();
    if (!deadlines.size) {
      window.removeEventListener('pageshow', schedule);
      document.removeEventListener('visibilitychange', schedule);
    }
  };
}

const serverSnapshot = () => false;

export function useCampaignExpiration(endsAt: string | undefined) {
  const { subscribe, snapshot } = useMemo(() => {
    if (!endsAt) return { subscribe: () => () => {}, snapshot: serverSnapshot };
    const deadline = Date.parse(endsAt);
    return {
      subscribe: (notify: () => void) => watch(deadline, notify),
      snapshot: () => expired(deadline),
    };
  }, [endsAt]);
  return useSyncExternalStore(subscribe, snapshot, serverSnapshot);
}
