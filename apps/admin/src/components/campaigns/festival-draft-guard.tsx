'use client';

import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';

const leaveWarning = 'تغییرات ذخیره‌نشده از دست می‌روند. از این مرحله خارج می‌شوید؟';
const DraftChanges = createContext<{
  mark(form: symbol): void;
  clear(form: symbol, continuing?: boolean): boolean;
} | null>(null);

type HistoryNavigationEvent = Event & {
  navigationType: string;
  destination: { sameDocument: boolean; url: string };
};

export function FestivalDraftGuard({ children }: { children: ReactNode }) {
  const [notice, setNotice] = useState(false);
  const [changes] = useState(() => {
    const forms = new Set<symbol>();
    let current: { href: string; state: unknown } | undefined;
    let confirmedTraversal = false;
    return {
      mark(form: symbol) {
        if (!forms.size) current = { href: window.location.href, state: window.history.state };
        forms.add(form);
      },
      clear(form: symbol, continuing = false) {
        forms.delete(form);
        if (continuing || !forms.size) setNotice(continuing && forms.size > 0);
        return forms.size === 0;
      },
      onLink(event: MouseEvent) {
        if (
          !forms.size ||
          event.defaultPrevented ||
          event.button ||
          event.metaKey ||
          event.ctrlKey ||
          event.shiftKey ||
          event.altKey ||
          !(event.target instanceof Element)
        )
          return;
        const anchor = event.target.closest('a[href]');
        if (
          !(anchor instanceof HTMLAnchorElement) ||
          (anchor.target && anchor.target !== '_self') ||
          anchor.hasAttribute('download')
        )
          return;
        const destination = new URL(anchor.href);
        if (
          destination.origin === location.origin &&
          destination.pathname === location.pathname &&
          destination.search === location.search
        )
          return;
        if (!window.confirm(leaveWarning)) {
          event.preventDefault();
          event.stopPropagation();
        }
      },
      onTraverse(event: Event) {
        const { navigationType, destination } = event as HistoryNavigationEvent;
        if (
          !forms.size ||
          navigationType !== 'traverse' ||
          !event.cancelable ||
          !destination.sameDocument ||
          destination.url === location.href
        )
          return;
        if (window.confirm(leaveWarning)) confirmedTraversal = true;
        else event.preventDefault();
      },
      onHistory(event: PopStateEvent) {
        if (confirmedTraversal) {
          confirmedTraversal = false;
          return;
        }
        if (
          !forms.size ||
          !current ||
          current.href === location.href ||
          window.confirm(leaveWarning)
        )
          return;
        event.stopImmediatePropagation();
        window.history.pushState(current.state, '', current.href);
      },
      onUnload(event: BeforeUnloadEvent) {
        if (!forms.size) return;
        event.preventDefault();
        event.returnValue = true;
      },
    };
  });
  useEffect(() => {
    const navigation = (window as Window & { navigation?: EventTarget }).navigation;
    document.addEventListener('click', changes.onLink, true);
    navigation?.addEventListener('navigate', changes.onTraverse);
    window.addEventListener('popstate', changes.onHistory, true);
    window.addEventListener('beforeunload', changes.onUnload);
    return () => {
      document.removeEventListener('click', changes.onLink, true);
      navigation?.removeEventListener('navigate', changes.onTraverse);
      window.removeEventListener('popstate', changes.onHistory, true);
      window.removeEventListener('beforeunload', changes.onUnload);
    };
  }, [changes]);

  return (
    <DraftChanges.Provider value={changes}>
      {notice && (
        <p role="status" className="text-sm">
          این فرم ذخیره شد. برای ادامه، تغییرات فرم دیگر این مرحله را هم ذخیره کنید.
        </p>
      )}
      {children}
    </DraftChanges.Provider>
  );
}

export function useFestivalDraftChanges() {
  const guard = useContext(DraftChanges);
  const [form] = useState(() => Symbol('festival form'));
  useEffect(
    () => () => {
      guard?.clear(form);
    },
    [form, guard],
  );
  return {
    changed: () => guard?.mark(form),
    saved: (continuing = false) => guard?.clear(form, continuing) ?? true,
  };
}
