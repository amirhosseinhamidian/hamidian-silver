'use client';

import { useRef, useState } from 'react';
import { productImageError, type DraftProductImage } from '@/lib/catalog/product-image-selection';
import type { DraftImage } from '@/lib/catalog/product-form-draft';

export type ProductImageUploadStatus =
  { state: 'uploading' } | { state: 'ready' } | { state: 'failed'; error: string };

type Attempt = Readonly<{ id: string; expiresAt?: number; controller?: AbortController }>;

export function useProductImageUploads(
  productId?: string,
  draftId?: string,
  restored: readonly DraftImage[] = [],
) {
  const session = useRef<string | null>(draftId ?? null);
  const cancellations = useRef(Promise.resolve());
  const attempts = useRef<Map<string, Attempt> | null>(null);
  attempts.current ??= new Map(
    restored.flatMap(({ id, uploadId }) =>
      uploadId ? [[id, { id: uploadId, expiresAt: Number.POSITIVE_INFINITY }]] : [],
    ),
  );
  const prepared = attempts.current;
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
    const previous = prepared.get(image.id);
    if (previous?.expiresAt && previous.expiresAt > Date.now()) return previous.id;
    if (previous?.controller) return;
    if (image.kind === 'saved') {
      show(image.id, {
        state: 'failed',
        error: 'فایل قابل بازیابی نیست. تصویر را دوباره انتخاب کنید.',
      });
      return;
    }
    const id = previous && !previous.expiresAt ? previous.id : crypto.randomUUID();
    const controller = new AbortController();
    const attempt = { id, controller };
    prepared.set(image.id, attempt);
    show(image.id, { state: 'uploading' });
    try {
      await cancellations.current;
      controller.signal.throwIfAborted();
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
          body: JSON.stringify({
            draftId: image.draftId,
            index: image.index,
            sourceImageUrl: image.url,
          }),
          signal: controller.signal,
        });
      }
      const result = await response.json().catch(() => null);
      if (!response.ok) throw new Error(productImageError(result));
      const expiresAt = Date.parse(result?.expiresAt);
      if (result?.id !== id || !Number.isFinite(expiresAt)) {
        throw new Error('نتیجهٔ بارگذاری تصویر دریافت نشد.');
      }
      if (controller.signal.aborted || prepared.get(image.id) !== attempt) {
        throw new Error('بارگذاری متوقف شد.');
      }
      prepared.set(image.id, { id, expiresAt });
      show(image.id, { state: 'ready' });
      return id;
    } catch (caught) {
      if (prepared.get(image.id) === attempt) {
        prepared.set(image.id, { id });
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
    const attempt = prepared.get(id);
    attempt?.controller?.abort();
    prepared.delete(id);
    setStatuses((current) => {
      const next = { ...current };
      delete next[id];
      return next;
    });
    return attempt;
  }

  function discard(id: string) {
    const attempt = forget(id);
    // A prepared image can still belong to the last saved manifest. Failed or pending uploads have no manifest reference.
    if (attempt && (!draftId || !attempt.expiresAt)) {
      const path = endpoint(attempt.id);
      cancellations.current = cancellations.current.then(async () => {
        await fetch(path, { method: 'DELETE' }).catch(() => undefined);
      });
    }
  }

  return {
    statuses,
    sessionId,
    prepare,
    discard,
    forget,
    preparedId: (id: string) => {
      const current = prepared.get(id);
      return current?.expiresAt && current.expiresAt > Date.now() ? current.id : undefined;
    },
    stop: (id: string) => prepared.get(id)?.controller?.abort(),
  };
}
