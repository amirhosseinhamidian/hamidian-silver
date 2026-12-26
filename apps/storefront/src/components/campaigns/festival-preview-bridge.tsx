'use client';

import type { components } from '@hamidian/contracts';
import { useEffect, useRef, useState, type MouseEvent } from 'react';
import { CampaignBanner } from '@/components/home/campaign-banner';
import { HomepageFestivalHero } from '@/components/home/homepage-festival-hero';
import {
  StorefrontHeader,
  type StorefrontNavigationCategory,
} from '@/components/layout/storefront-header';
import { FestivalLanding } from './festival-landing';
import { FestivalProducts } from './festival-products';

type Preview = components['schemas']['FestivalPreviewDto'];
const devices = {
  desktop: { width: 'w-[1280px]', label: 'دسکتاپ' },
  tablet: { width: 'w-[820px]', label: 'تبلت' },
  mobile: { width: 'w-[390px]', label: 'موبایل' },
  fullscreen: { width: 'w-full', label: 'تمام‌صفحه' },
} as const;
type Device = keyof typeof devices;

function validNonce(value: unknown): value is string {
  return typeof value === 'string' && /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(value);
}

function validSectionId(value: unknown): value is string {
  return typeof value === 'string' && /^[a-z0-9][a-z0-9-]{0,63}$/.test(value);
}

function includesSection(preview: Preview | null, id: string) {
  return (
    preview?.design.sections.some((section) => (section.id ?? section.kind.toLowerCase()) === id) ??
    false
  );
}

function isPreview(value: unknown): value is Preview {
  if (!value || typeof value !== 'object') return false;
  const preview = value as Partial<Preview>;
  return (
    typeof preview.title === 'string' &&
    typeof preview.story === 'string' &&
    typeof preview.slug === 'string' &&
    typeof preview.campaignId === 'string' &&
    typeof preview.endsAt === 'string' &&
    Number.isFinite(Date.parse(preview.endsAt)) &&
    Boolean(preview.design?.theme) &&
    Array.isArray(preview.design?.sections) &&
    preview.design.sections.every((section) => section && typeof section.kind === 'string') &&
    Array.isArray(preview.products?.items)
  );
}

function preventNavigation(event: MouseEvent<HTMLDivElement>) {
  const link = event.target instanceof Element ? event.target.closest('a') : null;
  if (!link) return;
  event.preventDefault();
  event.stopPropagation();
  const href = link.getAttribute('href');
  if (event.type === 'click' && href?.startsWith('#')) {
    document.getElementById(href.slice(1))?.scrollIntoView({ block: 'start' });
  }
}

function Frame({
  navigationCategories,
}: {
  navigationCategories: readonly StorefrontNavigationCategory[];
}) {
  const [data, setData] = useState<{ preview: Preview; initialSeconds: number } | null>(null);
  const [status, setStatus] = useState('');
  const [selectedId, setSelectedId] = useState<string>();
  const root = useRef<HTMLDivElement>(null);
  const lastClicked = useRef<string>(undefined);
  const frameToken = useRef('');
  useEffect(() => {
    const nonce = new URLSearchParams(window.location.hash.slice(1)).get('nonce');
    if (!validNonce(nonce) || window.parent === window) return;
    frameToken.current = nonce;
    function receive(event: MessageEvent) {
      if (
        event.origin !== window.location.origin ||
        event.source !== window.parent ||
        event.data?.nonce !== nonce
      )
        return;
      const message = event.data;
      if (message.kind === 'festival-preview-focus' && validSectionId(message.sectionId)) {
        setSelectedId(message.sectionId);
        return;
      }
      if (message.kind === 'festival-preview-status' && typeof message.message === 'string') {
        setStatus(message.message);
        return;
      }
      if (message.kind !== 'festival-preview-frame' || !isPreview(message.payload)) return;
      const preview = message.payload;
      setStatus('');
      setData({
        preview,
        initialSeconds:
          preview.timing === 'BEFORE' || preview.timing === 'AFTER'
            ? 0
            : Math.max(
                0,
                Math.ceil(
                  (Date.parse(preview.endsAt) -
                    (preview.previewTime ? Date.parse(preview.previewTime) : Date.now())) /
                    1000,
                ),
              ),
      });
    }
    window.addEventListener('message', receive);
    window.parent.postMessage(
      { kind: 'festival-preview-frame-ready', nonce },
      window.location.origin,
    );
    return () => window.removeEventListener('message', receive);
  }, []);

  const selectedVisible =
    selectedId !== undefined && includesSection(data?.preview ?? null, selectedId);
  useEffect(() => {
    if (!selectedId || !selectedVisible) return;
    if (selectedId === lastClicked.current) {
      lastClicked.current = undefined;
      return;
    }
    root.current
      ?.querySelector(`[data-festival-preview-section="${selectedId}"]`)
      ?.scrollIntoView({ block: 'nearest' });
  }, [selectedId, selectedVisible]);

  function selectSection(sectionId: string) {
    lastClicked.current = sectionId === selectedId ? undefined : sectionId;
    window.parent.postMessage(
      { kind: 'festival-preview-select', nonce: frameToken.current, sectionId },
      window.location.origin,
    );
  }

  function handleClick(event: MouseEvent<HTMLDivElement>) {
    preventNavigation(event);
    if (
      event.defaultPrevented ||
      selectedId === undefined ||
      !(event.target instanceof Element) ||
      event.target.closest('a,button,input,select,summary,textarea,label')
    )
      return;
    const section = event.target.closest<HTMLElement>('[data-festival-preview-section]');
    if (section?.dataset.festivalPreviewSection)
      selectSection(section.dataset.festivalPreviewSection);
  }

  if (!data)
    return (
      <p role="status" className="p-6">
        {status || 'پیش‌نمایش را از پنل کمپین باز کنید.'}
      </p>
    );
  const { preview, initialSeconds } = data;
  const banners = [
    { title: 'کاتالوگ محصولات', banner: preview.catalogBanner },
    { title: 'صفحهٔ دسته', banner: preview.categoryBanner },
    { title: 'صفحهٔ محصول', banner: preview.productBanner },
  ];
  const timingLabel = {
    BEFORE: 'قبل از شروع جشنواره',
    ACTIVE: 'هنگام آغاز جشنواره',
    AFTER: 'بعد از پایان جشنواره',
  } as const;
  return (
    <div
      ref={root}
      onClickCapture={handleClick}
      onAuxClickCapture={preventNavigation}
      onContextMenuCapture={preventNavigation}
    >
      <StorefrontHeader
        preview
        campaignNavigation={preview.navigation}
        campaignCountdown={preview.announcement}
        navigationCategories={navigationCategories}
      />
      {preview.timing && (
        <p className="bg-[var(--sf-color-surface)] p-3 text-center text-sm">
          پیش‌نمایش {timingLabel[preview.timing]}
        </p>
      )}
      {(preview.homepageSlide || banners.some(({ banner }) => banner)) && (
        <details className="sf-container py-4">
          <summary className="cursor-pointer font-semibold">پیش‌نمایش جایگاه‌های دیگر</summary>
          <div className="space-y-4 pt-4">
            {preview.homepageSlide && (
              <section aria-label="پیش‌نمایش اسلاید صفحهٔ نخست">
                <p className="mb-2 text-sm">
                  اسلایدر صفحهٔ نخست · جایگاه{' '}
                  {new Intl.NumberFormat('fa-IR').format(
                    preview.homepageSlide.display?.homePosition ?? 100,
                  )}
                </p>
                <HomepageFestivalHero primarySlides={[]} festival={preview.homepageSlide} preview />
              </section>
            )}
            {banners.map(
              ({ title, banner }) =>
                banner && (
                  <section key={title} aria-label={title}>
                    <p className="mb-2 text-sm">{title}</p>
                    <CampaignBanner banner={banner} preview contained={false} />
                  </section>
                ),
            )}
          </div>
        </details>
      )}
      <FestivalLanding
        preview
        {...preview}
        previewSelection={
          selectedId === undefined ? undefined : { sectionId: selectedId, onSelect: selectSection }
        }
        initialSeconds={initialSeconds}
        pathname={`/campaigns/${preview.slug}`}
      >
        <FestivalProducts preview products={preview.products} slug={preview.slug} />
      </FestivalLanding>
    </div>
  );
}

function PreviewWindow({ adminOrigin }: { adminOrigin: string }) {
  const [preview, setPreview] = useState<Preview | null>(null);
  const [status, setStatus] = useState('');
  const [device, setDevice] = useState<Device>('desktop');
  const [nonce, setNonce] = useState('');
  const [invalid, setInvalid] = useState(false);
  const target = useRef<HTMLIFrameElement>(null);
  const windowContent = useRef<HTMLElement>(null);
  const ready = useRef(false);
  const data = useRef<Preview | null>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.hash.slice(1));
    const token = params.get('nonce');
    const origin = params.get('admin');
    const opener = window.opener;
    if (!validNonce(token) || !origin || origin !== adminOrigin || !opener) {
      const timer = window.setTimeout(() => setInvalid(true), 0);
      return () => window.clearTimeout(timer);
    }

    let focused: string | undefined;
    let latestStatus = '';
    function deliver(message: Record<string, unknown>) {
      if (!ready.current) return;
      target.current?.contentWindow?.postMessage(
        { ...message, nonce: token },
        window.location.origin,
      );
    }
    function receive(event: MessageEvent) {
      const message = event.data;
      if (message?.nonce !== token) return;
      if (event.origin === origin && event.source === opener) {
        if (message.kind === 'festival-preview' && isPreview(message.payload)) {
          data.current = message.payload;
          latestStatus = '';
          setStatus('');
          setPreview(message.payload);
          deliver({ kind: 'festival-preview-frame', payload: message.payload });
        } else if (message.kind === 'festival-preview-focus' && validSectionId(message.sectionId)) {
          focused = message.sectionId;
          deliver({ kind: message.kind, sectionId: focused });
        } else if (
          message.kind === 'festival-preview-status' &&
          typeof message.message === 'string'
        ) {
          latestStatus = message.message;
          setStatus(latestStatus);
          deliver({ kind: message.kind, message: latestStatus });
        }
        return;
      }
      if (event.origin !== window.location.origin || event.source !== target.current?.contentWindow)
        return;
      if (message.kind === 'festival-preview-frame-ready') {
        ready.current = true;
        if (data.current) deliver({ kind: 'festival-preview-frame', payload: data.current });
        if (focused) deliver({ kind: 'festival-preview-focus', sectionId: focused });
        if (latestStatus) deliver({ kind: 'festival-preview-status', message: latestStatus });
      } else if (
        focused &&
        message.kind === 'festival-preview-select' &&
        validSectionId(message.sectionId) &&
        includesSection(data.current, message.sectionId)
      ) {
        opener.postMessage(
          { kind: message.kind, nonce: token, sectionId: message.sectionId },
          origin,
        );
      }
    }
    window.addEventListener('message', receive);
    const begin = window.setTimeout(() => {
      setNonce(token);
      opener.postMessage({ kind: 'festival-preview-ready', nonce: token }, origin);
    }, 0);
    return () => {
      window.clearTimeout(begin);
      window.removeEventListener('message', receive);
    };
  }, [adminOrigin]);

  function resize(next: Device) {
    setDevice(next);
    if (next === 'fullscreen' && !document.fullscreenElement) {
      void windowContent.current?.requestFullscreen?.().catch(() => undefined);
    } else if (next !== 'fullscreen' && document.fullscreenElement === windowContent.current) {
      void document.exitFullscreen().catch(() => undefined);
    }
  }

  if (invalid) return <p className="p-6">پیش‌نمایش را از پنل کمپین باز کنید.</p>;
  if (!nonce) return <p className="p-6">در حال اتصال به پنل…</p>;
  return (
    <main
      ref={windowContent}
      className="flex h-dvh flex-col gap-3 bg-[var(--sf-color-surface)] p-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p role="status" className="text-sm">
          {status
            ? preview
              ? `آخرین طرح موفق · ${status}`
              : status
            : `پیش‌نمایش خصوصی · ${preview?.title ?? 'در انتظار طرح جشنواره…'}`}
        </p>
        <div role="group" aria-label="اندازهٔ پیش‌نمایش" className="flex flex-wrap gap-1">
          {(Object.keys(devices) as Device[]).map((option) => (
            <button
              key={option}
              type="button"
              aria-pressed={option === device}
              className="min-h-9 rounded border border-current px-2 text-sm aria-pressed:bg-[var(--sf-color-ink)] aria-pressed:text-[var(--sf-color-inverse)]"
              onClick={() => resize(option)}
            >
              {devices[option].label}
            </button>
          ))}
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-x-auto">
        <iframe
          ref={target}
          title="طرح صفحهٔ جشنواره"
          sandbox="allow-scripts allow-same-origin"
          src={`/campaign-preview?frame=1#nonce=${nonce}`}
          className={`mx-auto block h-full max-w-none rounded-sm border border-[var(--sf-color-border)] bg-white ${devices[device].width}`}
        />
      </div>
    </main>
  );
}

export function FestivalPreviewBridge({
  frame,
  adminOrigin,
  navigationCategories,
}: {
  frame: boolean;
  adminOrigin: string;
  navigationCategories: readonly StorefrontNavigationCategory[];
}) {
  return frame ? (
    <Frame navigationCategories={navigationCategories} />
  ) : (
    <PreviewWindow adminOrigin={adminOrigin} />
  );
}
