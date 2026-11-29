'use client';

import { useEffect, useState } from 'react';
import { AUTHENTICATION_ENDED_EVENT, AUTHENTICATION_SUCCEEDED_EVENT } from '@/lib/auth/events';

type Resource<Value> =
  { status: 'loading' | 'anonymous' | 'error' } | { status: 'ready'; data: Value };

export function useClubResource<Value>(
  path: string,
  revision = 0,
  validate?: (value: Value) => boolean,
): Resource<Value> {
  const key = `${path}:${revision}`;
  const [current, setCurrent] = useState<{ key: string; state: Resource<Value> }>();

  useEffect(() => {
    let pending: AbortController | undefined;
    function set(state: Resource<Value>) {
      setCurrent({ key, state });
    }
    function load() {
      pending?.abort();
      const controller = new AbortController();
      pending = controller;
      void fetch(path, { cache: 'no-store', signal: controller.signal })
        .then(async (response) => {
          if (controller.signal.aborted) return;
          if (response.status === 401) {
            set({ status: 'anonymous' });
            return;
          }
          if (!response.ok) throw new Error('Account request failed.');
          const data = (await response.json()) as Value;
          if (!data || (validate && !validate(data))) throw new Error('Invalid account response.');
          if (!controller.signal.aborted) set({ status: 'ready', data });
        })
        .catch(() => {
          if (!controller.signal.aborted) set({ status: 'error' });
        });
    }
    function reopen() {
      set({ status: 'loading' });
      load();
    }
    function onPageShow(event: PageTransitionEvent) {
      if (event.persisted) reopen();
    }
    function signOut() {
      pending?.abort();
      set({ status: 'anonymous' });
    }
    load();
    window.addEventListener('pageshow', onPageShow);
    window.addEventListener(AUTHENTICATION_SUCCEEDED_EVENT, reopen);
    window.addEventListener(AUTHENTICATION_ENDED_EVENT, signOut);
    return () => {
      pending?.abort();
      window.removeEventListener('pageshow', onPageShow);
      window.removeEventListener(AUTHENTICATION_SUCCEEDED_EVENT, reopen);
      window.removeEventListener(AUTHENTICATION_ENDED_EVENT, signOut);
    };
  }, [key, path, validate]);

  return current?.key === key ? current.state : { status: 'loading' };
}
