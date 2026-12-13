'use client';

import type { ProductStorefrontPreview, ProductStorefrontPreviewState } from '@hamidian/contracts';
import { useEffect, useRef, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { productDraftLogoutSignal } from '@/lib/catalog/product-form-draft-local';

type Viewer = {
  popup: Window;
  ready: boolean;
  request?: AbortController;
  send: (payload: ProductStorefrontPreviewState) => void;
  dispose: () => void;
};

export function ProductLivePreview({
  load,
  revisionKey,
  disabled,
  saved = false,
}: {
  load: (signal: AbortSignal) => Promise<ProductStorefrontPreview>;
  revisionKey: string;
  disabled?: boolean;
  saved?: boolean;
}) {
  const viewer = useRef<Viewer | null>(null);
  const [opened, setOpened] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    function close() {
      viewer.current?.dispose();
      viewer.current = null;
    }
    function logout() {
      close();
      setOpened(false);
    }
    function otherTabLogout(event: StorageEvent) {
      if (event.key === productDraftLogoutSignal) logout();
    }
    window.addEventListener(productDraftLogoutSignal, logout);
    window.addEventListener('storage', otherTabLogout);
    return () => {
      close();
      window.removeEventListener(productDraftLogoutSignal, logout);
      window.removeEventListener('storage', otherTabLogout);
    };
  }, []);

  useEffect(() => {
    const current = viewer.current;
    if (!current) return;
    current.request?.abort();
    current.request = undefined;
    if (current.ready) current.send({ status: 'stale' });
  }, [revisionKey]);

  function refresh(connection: Viewer, request: AbortController) {
    connection.send({ status: 'loading' });
    void load(request.signal)
      .then((data) => {
        if (!request.signal.aborted) connection.send({ status: 'ready', data });
      })
      .catch((cause: unknown) => {
        if (request.signal.aborted) return;
        connection.send({ status: 'unavailable' });
        setError(cause instanceof Error ? cause.message : 'دریافت پیش‌نمایش ناموفق بود.');
      });
  }

  function open() {
    setError('');
    const current = viewer.current;
    if (current && !current.popup.closed) {
      current.popup.focus();
      if (current.ready) {
        current.request?.abort();
        current.request = new AbortController();
        refresh(current, current.request);
      }
      return;
    }
    current?.dispose();
    const url = new URL(
      '/product-preview',
      process.env.NEXT_PUBLIC_STOREFRONT_URL ||
        (process.env.NODE_ENV === 'development'
          ? 'http://localhost:3001'
          : 'https://hamidian.shop'),
    );
    const nonce = crypto.randomUUID();
    url.hash = new URLSearchParams({ nonce, admin: location.origin }).toString();
    const popup = window.open(url.href, '_blank', 'popup,width=1320,height=900');
    if (!popup) {
      setError('برای باز کردن پیش‌نمایش، باز شدن پنجرهٔ جدید را در مرورگر مجاز کنید.');
      return;
    }

    const request = new AbortController();
    const connection: Viewer = {
      popup,
      ready: false,
      request,
      send: (payload) => popup.postMessage({ kind: 'product-preview', nonce, payload }, url.origin),
      dispose: () => {
        connection.request?.abort();
        window.clearTimeout(timeout);
        window.clearInterval(closeCheck);
        window.removeEventListener('message', receive);
        popup.close();
      },
    };
    function receive(event: MessageEvent) {
      if (
        event.origin !== url.origin ||
        event.source !== popup ||
        event.data?.nonce !== nonce ||
        event.data?.kind !== 'product-preview-ready'
      )
        return;
      window.clearTimeout(timeout);
      if (connection.ready) {
        connection.request?.abort();
        connection.send({ status: 'stale' });
        return;
      }
      connection.ready = true;
      if (request.signal.aborted) connection.send({ status: 'stale' });
      else refresh(connection, request);
    }
    function close() {
      connection.dispose();
      if (viewer.current === connection) {
        viewer.current = null;
        setOpened(false);
      }
    }
    const timeout = window.setTimeout(() => {
      close();
      setError('اتصال به پیش‌نمایش ممکن نشد. نشانی فروشگاه و پنل را بررسی کنید.');
    }, 15_000);
    const closeCheck = window.setInterval(() => {
      if (popup.closed) close();
    }, 600);
    window.addEventListener('message', receive);
    viewer.current = connection;
    setOpened(true);
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button type="button" size="sm" variant="outline" disabled={disabled} onClick={open}>
        {opened ? 'تازه‌کردن پیش‌نمایش فروشگاه' : 'پیش‌نمایش فروشگاه'}
      </Button>
      {saved && <p className="text-xs text-[var(--admin-color-muted)]">نسخهٔ ذخیره‌شدهٔ محصول</p>}
      {error && <Alert tone="warning">{error}</Alert>}
    </div>
  );
}
