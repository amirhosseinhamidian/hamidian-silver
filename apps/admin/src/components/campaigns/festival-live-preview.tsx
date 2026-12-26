'use client';

import type { components } from '@hamidian/contracts';
import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/select';
import { campaignError } from '@/lib/campaigns/campaign-api-errors';

type Draft = components['schemas']['FestivalPreviewDraftDto'];
type Preview = components['schemas']['FestivalPreviewDto'];
export const FestivalPreviewSelectionContext = createContext<{
  sectionId?: string;
  onSelectSection: (id: string) => void;
} | null>(null);

type ViewerMessage =
  | { kind: 'festival-preview'; payload: Preview }
  | { kind: 'festival-preview-focus'; sectionId: string }
  | { kind: 'festival-preview-status'; message: string };

type Viewer = { popup: Window; send: (message: ViewerMessage) => void; dispose: () => void };
const waitingForDraft = 'پس از تکمیل فیلدها و بارگذاری رسانه، پیش‌نمایش به‌روز می‌شود.';
const fetching = 'در حال به‌روزرسانی پیش‌نمایش…';

export function FestivalLivePreview({
  campaignId,
  draft,
}: {
  campaignId: string;
  draft: Draft | null;
}) {
  const selection = useContext(FestivalPreviewSelectionContext);
  const viewer = useRef<Viewer | null>(null);
  const selectionHandler = useRef(selection?.onSelectSection);
  const [retry, setRetry] = useState(0);
  const [requestError, setRequestError] = useState(false);
  const [connectionVersion, setConnectionVersion] = useState(0);
  const connected = connectionVersion > 0;
  const [error, setError] = useState<string | null>(null);
  const [updating, setUpdating] = useState(false);
  const [timing, setTiming] = useState<NonNullable<Draft['timing']> | 'ALL'>('ALL');
  const body = draft
    ? JSON.stringify({ ...draft, timing: timing === 'ALL' ? undefined : timing })
    : null;

  useEffect(() => () => viewer.current?.dispose(), []);
  useEffect(() => {
    selectionHandler.current = selection?.onSelectSection;
  }, [selection]);

  useEffect(() => {
    if (connected && selection?.sectionId) {
      viewer.current?.send({ kind: 'festival-preview-focus', sectionId: selection.sectionId });
    }
  }, [connected, connectionVersion, selection?.sectionId]);

  function open() {
    if (viewer.current && !viewer.current.popup.closed) {
      viewer.current.popup.focus();
      return;
    }
    viewer.current?.dispose();
    setConnectionVersion(0);
    setError(null);
    setRequestError(false);
    const url = new URL(
      '/campaign-preview',
      process.env.NEXT_PUBLIC_STOREFRONT_URL ||
        (process.env.NODE_ENV === 'development'
          ? 'http://localhost:3001'
          : 'https://hamidian.shop'),
    );
    const nonce = crypto.randomUUID();
    url.hash = new URLSearchParams({ nonce, admin: window.location.origin }).toString();
    const popup = window.open(url.href, '_blank', 'popup,width=1320,height=900');
    if (!popup) {
      setError('برای باز کردن پیش‌نمایش، پنجرهٔ جدید را در مرورگر مجاز کنید.');
      return;
    }
    const target = popup;
    const connectionTimeout = window.setTimeout(() => {
      if (viewer.current?.popup !== target) return;
      viewer.current.dispose();
      viewer.current = null;
      setError('اتصال به پیش‌نمایش ممکن نشد. نشانی فروشگاه و پنل را بررسی کنید.');
    }, 15_000);
    const closeCheck = window.setInterval(() => {
      if (!target.closed || viewer.current?.popup !== target) return;
      viewer.current.dispose();
      viewer.current = null;
      setConnectionVersion(0);
      setUpdating(false);
    }, 1_000);

    function receive(event: MessageEvent) {
      if (event.origin !== url.origin || event.source !== target || event.data?.nonce !== nonce)
        return;
      if (event.data.kind === 'festival-preview-ready') {
        window.clearTimeout(connectionTimeout);
        setConnectionVersion((version) => version + 1);
      } else if (
        event.data.kind === 'festival-preview-select' &&
        typeof event.data.sectionId === 'string' &&
        /^[a-z0-9][a-z0-9-]{0,63}$/.test(event.data.sectionId)
      ) {
        selectionHandler.current?.(event.data.sectionId);
      }
    }
    window.addEventListener('message', receive);
    viewer.current = {
      popup: target,
      send: (message) => target.postMessage({ ...message, nonce }, url.origin),
      dispose: () => {
        window.clearTimeout(connectionTimeout);
        window.clearInterval(closeCheck);
        window.removeEventListener('message', receive);
        target.close();
      },
    };
  }

  useEffect(() => {
    const target = viewer.current;
    if (!connectionVersion || !target) return;
    if (!body) {
      target.send({ kind: 'festival-preview-status', message: waitingForDraft });
      return;
    }
    const controller = new AbortController();
    const delay = window.setTimeout(async () => {
      setUpdating(true);
      setError(null);
      setRequestError(false);
      target.send({ kind: 'festival-preview-status', message: fetching });
      try {
        const response = await fetch(`/api/campaigns/${campaignId}/design/preview`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body,
          signal: controller.signal,
          cache: 'no-store',
        });
        if (!response.ok) throw new Error(await campaignError(response));
        const data = (await response.json()) as Preview;
        if (!controller.signal.aborted && viewer.current === target && !target.popup.closed)
          target.send({ kind: 'festival-preview', payload: data });
      } catch (failure) {
        if (!controller.signal.aborted && viewer.current === target && !target.popup.closed) {
          const message =
            failure instanceof Error ? failure.message : 'دریافت پیش‌نمایش انجام نشد.';
          setError(message);
          setRequestError(true);
          target.send({ kind: 'festival-preview-status', message });
        }
      } finally {
        if (!controller.signal.aborted) setUpdating(false);
      }
    }, 450);
    return () => {
      window.clearTimeout(delay);
      controller.abort();
    };
  }, [body, campaignId, connectionVersion, retry]);

  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button variant="outline" onClick={open}>
        باز کردن پیش‌نمایش زنده
      </Button>
      <Select
        aria-label="زمان پیش‌نمایش جشنواره"
        value={timing}
        className="w-full sm:w-48"
        onValueChange={(value) => {
          if (value === 'ALL' || value === 'BEFORE' || value === 'ACTIVE' || value === 'AFTER')
            setTiming(value);
        }}
        options={[
          { value: 'ALL', label: 'همهٔ بخش‌های طرح' },
          { value: 'BEFORE', label: 'قبل از شروع' },
          { value: 'ACTIVE', label: 'هنگام آغاز' },
          { value: 'AFTER', label: 'بعد از پایان' },
        ]}
      />
      <p role="status" className="text-xs text-[var(--admin-color-muted)]">
        {!body
          ? waitingForDraft
          : connected && updating
            ? fetching
            : connected
              ? requestError
                ? 'آخرین تغییرات به پنجرهٔ پیش‌نمایش نرسید.'
                : 'پیش‌نمایش متصل است.'
              : 'تغییرات فرم در پنجرهٔ پیش‌نمایش دیده می‌شوند.'}
      </p>
      {error && (
        <Alert
          tone="danger"
          action={
            requestError && body && connected ? (
              <Button size="sm" variant="outline" onClick={() => setRetry((value) => value + 1)}>
                تلاش دوباره
              </Button>
            ) : undefined
          }
        >
          {error}
        </Alert>
      )}
    </div>
  );
}
