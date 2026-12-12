'use client';

import { useRef, useState } from 'react';
import { productImageError, type DraftProductImage } from '@/lib/catalog/product-image-selection';

export type ProductImageUploadStatus =
  { state: 'uploading' } | { state: 'ready' } | { state: 'failed'; error: string };

type Attempt = Readonly<{ id: string; expiresAt?: number; controller?: AbortController }>;

export function useProductImageUploads(productId?: string) {
  const session = useRef<string>(null);
  const attempts = useRef(new Map<string, Attempt>());
  const [statuses, setStatuses] = useState<Record<string, ProductImageUploadStatus>>({});

  function sessionId() {
    session.current ??= crypto.randomUUID();
    return session.current;
  }

  function endpoint(id: string) {
    return `/api/catalog/image-uploads/${sessionId()}/${id}`;
  }

  function show(id: string, status: ProductImageUploadStatus) {
    setStatuses((current) => ({ ...current, [id]: status }));
  }

  async function prepare(image: DraftProductImage): Promise<string | undefined> {
    const previous = attempts.current.get(image.id);
    if (previous?.expiresAt && previous.expiresAt > Date.now()) return previous.id;
    if (previous?.controller) return;
    const id = previous && !previous.expiresAt ? previous.id : crypto.randomUUID();
    const controller = new AbortController();
    const attempt = { id, controller };
    attempts.current.set(image.id, attempt);
    show(image.id, { state: 'uploading' });
    try {
      const path = endpoint(id);
      let response: Response;
      if (image.kind === 'local') {
        const body = new FormData();
        body.set('file', image.file);
        const query = productId ? `?productId=${encodeURIComponent(productId)}` : '';
        response = await fetch(`${path}${query}`, {
          method: 'POST',
          body,
          signal: controller.signal,
        });
      } else {
        response = await fetch(path, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ draftId: image.draftId, index: image.index }),
          signal: controller.signal,
        });
      }
      const result = await response.json().catch(() => null);
      if (!response.ok) throw new Error(productImageError(result));
      const expiresAt = Date.parse(result?.expiresAt);
      if (result?.id !== id || !Number.isFinite(expiresAt)) {
        throw new Error('نتیجهٔ بارگذاری تصویر دریافت نشد.');
      }
      if (controller.signal.aborted || attempts.current.get(image.id) !== attempt) {
        throw new Error('بارگذاری متوقف شد.');
      }
      attempts.current.set(image.id, { id, expiresAt });
      show(image.id, { state: 'ready' });
      return id;
    } catch (caught) {
      if (attempts.current.get(image.id) === attempt) {
        attempts.current.set(image.id, { id });
        show(image.id, {
          state: 'failed',
          error: controller.signal.aborted
            ? 'بارگذاری متوقف شد.'
            : caught instanceof Error
              ? caught.message
              : productImageError(null),
        });
      }
    }
  }

  function forget(id: string) {
    const attempt = attempts.current.get(id);
    attempt?.controller?.abort();
    attempts.current.delete(id);
    setStatuses((current) => {
      const next = { ...current };
      delete next[id];
      return next;
    });
    return attempt;
  }

  function discard(id: string) {
    const attempt = forget(id);
    if (attempt) void fetch(endpoint(attempt.id), { method: 'DELETE' }).catch(() => undefined);
  }

  return {
    statuses,
    sessionId,
    prepare,
    discard,
    forget,
    stop: (id: string) => attempts.current.get(id)?.controller?.abort(),
  };
}
