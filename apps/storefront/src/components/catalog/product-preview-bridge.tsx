'use client';

import type { ProductStorefrontPreview, ProductStorefrontPreviewState } from '@hamidian/contracts';
import { useEffect, useRef, useState } from 'react';
import { CatalogProductCard } from './catalog-product-card';
import { ProductDetailContent } from './product-detail-content';

const widths = { desktop: 1280, mobile: 390 };
const number = new Intl.NumberFormat('fa-IR');
const date = new Intl.DateTimeFormat('fa-IR', {
  dateStyle: 'short',
  timeStyle: 'medium',
  timeZone: 'Asia/Tehran',
});
const controlClass =
  'min-h-10 rounded border border-current px-3 text-sm aria-pressed:bg-[var(--sf-color-ink)] aria-pressed:text-white';

function previewNonce() {
  const nonce = new URLSearchParams(location.hash.slice(1)).get('nonce');
  return nonce && /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(nonce) ? nonce : null;
}

function Frame() {
  const [preview, setPreview] = useState<Pick<ProductStorefrontPreview, 'product' | 'revision'>>();
  useEffect(() => {
    const nonce = previewNonce();
    if (!nonce || window.parent === window) return;
    let urls: string[] = [];
    function releaseImages() {
      urls.forEach((url) => URL.revokeObjectURL(url));
      urls = [];
    }
    function receive(event: MessageEvent) {
      if (
        event.origin !== location.origin ||
        event.source !== window.parent ||
        event.data?.kind !== 'product-preview-frame' ||
        event.data.nonce !== nonce
      )
        return;
      releaseImages();
      const data = event.data.payload as ProductStorefrontPreview | null;
      if (!data) {
        setPreview(undefined);
        return;
      }
      const media = [...data.product.media];
      for (const { index, file } of data.images) {
        if (
          !media[index] ||
          !(file instanceof Blob) ||
          !/^image\/(jpeg|png|webp|avif)$/.test(file.type)
        )
          continue;
        const url = URL.createObjectURL(file);
        urls.push(url);
        media[index] = { ...media[index], url, mimeType: file.type };
      }
      setPreview({
        revision: data.revision,
        product: {
          ...data.product,
          media,
          primaryMedia: data.source === 'form' ? (media[0] ?? null) : data.product.primaryMedia,
        },
      });
    }
    window.addEventListener('message', receive);
    window.parent.postMessage({ kind: 'product-preview-frame-ready', nonce }, location.origin);
    return () => {
      releaseImages();
      window.removeEventListener('message', receive);
    };
  }, []);

  if (!preview) return <p className="p-6">پیش‌نمایش را از پنل محصول باز کنید.</p>;
  const { product } = preview;
  return (
    <main className="sf-container pb-36 pt-8" key={preview.revision}>
      <section
        aria-label="پیش‌نمایش کارت محصول"
        className="mb-9 border-b border-[var(--sf-color-border)] pb-8"
      >
        <h2 className="mb-3 text-sm">کارت محصول</h2>
        <ul className="grid grid-cols-2 gap-x-3 sm:gap-x-5 lg:grid-cols-4">
          <CatalogProductCard product={product} preview />
        </ul>
      </section>
      <ProductDetailContent product={product} preview />
    </main>
  );
}

function PreviewWindow({ adminOrigin }: { adminOrigin: string }) {
  const [nonce, setNonce] = useState('');
  const [device, setDevice] = useState<keyof typeof widths>('desktop');
  const [status, setStatus] = useState<ProductStorefrontPreviewState['status']>();
  const [last, setLast] =
    useState<
      Pick<ProductStorefrontPreview, 'revision' | 'source' | 'updatedAt' | 'missingImages'>
    >();
  const target = useRef<HTMLIFrameElement>(null);

  useEffect(() => {
    const token = previewNonce();
    const admin = new URLSearchParams(location.hash.slice(1)).get('admin');
    const opener = window.opener;
    if (!token || admin !== adminOrigin || !opener) return;
    let data: ProductStorefrontPreview | null = null;
    let ready = false;
    function deliver() {
      if (ready)
        target.current?.contentWindow?.postMessage(
          { kind: 'product-preview-frame', nonce: token, payload: data },
          location.origin,
        );
    }
    function receive(event: MessageEvent) {
      if (event.data?.nonce !== token) return;
      if (
        event.origin === adminOrigin &&
        event.source === opener &&
        event.data.kind === 'product-preview'
      ) {
        const next = event.data.payload as ProductStorefrontPreviewState;
        setStatus(next.status);
        if (next.status === 'ready') {
          data = next.data;
          const { revision, source, updatedAt, missingImages } = data;
          setLast({ revision, source, updatedAt, missingImages });
          deliver();
        } else if (next.status === 'unavailable') {
          data = null;
          setLast(undefined);
          deliver();
        }
      } else if (
        event.origin === location.origin &&
        event.source === target.current?.contentWindow &&
        event.data.kind === 'product-preview-frame-ready'
      ) {
        ready = true;
        deliver();
      }
    }
    window.addEventListener('message', receive);
    const start = window.setTimeout(() => {
      setNonce(token);
      opener.postMessage({ kind: 'product-preview-ready', nonce: token }, adminOrigin);
    }, 0);
    return () => {
      window.clearTimeout(start);
      window.removeEventListener('message', receive);
    };
  }, [adminOrigin]);

  if (!nonce) return <p className="p-6">پیش‌نمایش را از پنل محصول باز کنید.</p>;
  return (
    <main className="flex h-dvh flex-col gap-3 bg-[var(--sf-color-surface)] p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p role="status" className="text-sm">
          {status === 'stale'
            ? last?.source === 'catalog'
              ? 'فرم تغییر کرده است. برای دیدن تغییرات، محصول را ذخیره و پیش‌نمایش را تازه کنید.'
              : 'فرم تغییر کرده است. برای دیدن آخرین نسخه، از فرم پیش‌نمایش را تازه کنید.'
            : status === 'unavailable'
              ? 'دریافت پیش‌نمایش ممکن نشد. دسترسی و نسخهٔ فرم را در پنل بررسی کنید.'
              : status === 'ready'
                ? 'پیش‌نمایش خصوصی محصول'
                : 'در حال دریافت پیش‌نمایش…'}
          {last && (
            <span className="block">
              {last.source === 'form'
                ? `نسخهٔ ${number.format(Number(last.revision))} فرم`
                : 'نسخهٔ ذخیره‌شدهٔ محصول · زمان دریافت'}
              {' · '}
              {date.format(new Date(last.updatedAt))}
              {!!last.missingImages &&
                ` · ${number.format(last.missingImages)} تصویر در دسترس نیست`}
            </span>
          )}
        </p>
        <div role="group" aria-label="اندازهٔ پیش‌نمایش" className="flex flex-wrap gap-2">
          <button
            type="button"
            className={controlClass}
            aria-pressed={device === 'desktop'}
            onClick={() => setDevice('desktop')}
          >
            دسکتاپ
          </button>
          <button
            type="button"
            className={controlClass}
            aria-pressed={device === 'mobile'}
            onClick={() => setDevice('mobile')}
          >
            موبایل
          </button>
          <button
            type="button"
            className={controlClass}
            onClick={() => {
              window.opener?.focus();
              window.close();
            }}
          >
            بازگشت به فرم
          </button>
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-x-auto">
        <iframe
          ref={target}
          title="کارت و صفحهٔ محصول"
          sandbox="allow-scripts allow-same-origin"
          src={`/product-preview?frame=1#nonce=${nonce}`}
          className="mx-auto block h-full max-w-none rounded bg-white ring-1 ring-inset ring-[var(--sf-color-border)]"
          style={{ width: widths[device] }}
        />
      </div>
    </main>
  );
}

export function ProductPreviewBridge({
  frame,
  adminOrigin,
}: {
  frame: boolean;
  adminOrigin: string;
}) {
  return frame ? <Frame /> : <PreviewWindow adminOrigin={adminOrigin} />;
}
