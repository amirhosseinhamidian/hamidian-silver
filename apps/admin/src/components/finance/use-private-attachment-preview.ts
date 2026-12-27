'use client';

import { useEffect, useState } from 'react';
import { isAttachmentImage } from './attachment-types';

const uuid = '[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}';
const paymentReceipt = new RegExp(`^/api/payment-receipts/${uuid}$`, 'i');
const financeDocument = new RegExp(
  `^/api/finance/(?:[a-z0-9-]+/)+documents/(?:[a-z0-9-]+/)*${uuid}$`,
  'i',
);

export function privateAttachmentPath(path: string) {
  return financeDocument.test(path) || paymentReceipt.test(path) ? path : undefined;
}

export function canPreviewPrivateAttachment(path: string, mimeType?: string) {
  return Boolean(
    privateAttachmentPath(path) &&
    (isAttachmentImage(mimeType) || (!mimeType && paymentReceipt.test(path))),
  );
}

const pendingPreviews = new Set<() => void>();
let activePreviews = 0;
const concurrentPreviews = 3;

function drainPreviewQueue() {
  for (const start of pendingPreviews) {
    if (activePreviews >= concurrentPreviews) break;
    pendingPreviews.delete(start);
    start();
  }
}

function enqueuePreview(signal: AbortSignal, load: () => Promise<void>) {
  const start = () => {
    activePreviews += 1;
    void load().finally(() => {
      activePreviews -= 1;
      drainPreviewQueue();
    });
  };
  pendingPreviews.add(start);
  signal.addEventListener('abort', () => pendingPreviews.delete(start), { once: true });
  drainPreviewQueue();
}

type Preview = { url: string } | { failed: true };

export function usePrivateAttachmentPreview(
  path: string | undefined,
  mimeType: string | undefined,
  visible: boolean,
) {
  const [result, setResult] = useState<{ path: string; mimeType?: string; value: Preview }>();

  useEffect(() => {
    if (!path || !visible || !canPreviewPrivateAttachment(path, mimeType)) return;
    const controller = new AbortController();
    const { signal } = controller;
    let url: string | undefined;
    const save = (value: Preview) => {
      if (!signal.aborted) setResult({ path, mimeType, value });
    };

    enqueuePreview(signal, async () => {
      try {
        const response = await fetch(path, {
          cache: 'no-store',
          credentials: 'same-origin',
          redirect: 'error',
          signal,
        });
        if (!response.ok) throw new Error();
        const contentType = response.headers.get('Content-Type')?.split(';')[0];
        const type = mimeType ?? contentType;
        if (
          !isAttachmentImage(type) ||
          (contentType !== type &&
            (paymentReceipt.test(path) || contentType !== 'application/octet-stream'))
        ) {
          throw new Error();
        }
        const file = await response.blob();
        const limit = paymentReceipt.test(path) ? 10 : 5;
        if (!file.size || file.size > limit * 1024 * 1024) throw new Error();
        if (signal.aborted) return;
        url = URL.createObjectURL(file.slice(0, file.size, type));
        save({ url });
      } catch {
        save({ failed: true });
      }
    });

    return () => {
      controller.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [path, mimeType, visible]);

  return result && result.path === path && result.mimeType === mimeType ? result.value : undefined;
}
