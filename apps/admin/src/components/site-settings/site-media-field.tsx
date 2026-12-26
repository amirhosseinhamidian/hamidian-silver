'use client';

import Image from 'next/image';
import { type ChangeEvent, useState } from 'react';

import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import type { SiteMedia } from '@/lib/site-settings/site-settings-model';

const ACCEPTED_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/avif']);
const MAX_BYTES = 10 * 1024 * 1024;

function responseMessage(payload: unknown): string {
  if (typeof payload === 'object' && payload !== null) {
    const message = (payload as Record<string, unknown>).message;
    if (typeof message === 'string') return message;
    if (Array.isArray(message)) return message.join('، ');
  }
  return 'آپلود تصویر انجام نشد.';
}

const mediaFrame = {
  wide: 'aspect-[16/7]',
  'page-desktop': 'aspect-[1942/809]',
  mobile: 'mx-auto aspect-[3/4] max-h-80',
  card: 'aspect-[4/3]',
  'festival-desktop': 'aspect-[3/1]',
  'festival-hero-desktop': 'aspect-video',
  'festival-hero-mobile': 'aspect-[4/5]',
};

export function SiteMediaField({
  label,
  media,
  altText,
  disabled = false,
  uploadUrl = '/api/site-settings/media',
  aspect = 'wide',
  displayFit = 'cover',
  previewMedia = media,
  allowCampaignGif = false,
  hint,
  onUploaded,
  onClear,
  onPendingChange,
}: Readonly<{
  label: string;
  media: SiteMedia | null;
  altText: string;
  disabled?: boolean;
  uploadUrl?: string;
  aspect?: keyof typeof mediaFrame;
  displayFit?: 'cover' | 'contain';
  previewMedia?: SiteMedia | null;
  allowCampaignGif?: boolean;
  hint?: string;
  onUploaded: (media: SiteMedia) => void;
  onClear?: () => void;
  onPendingChange?: (pending: boolean) => void;
}>) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function upload(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    if (!file) return;
    const isGif = allowCampaignGif && file.type === 'image/gif';
    if (isGif && file.size > 4 * 1024 * 1024) {
      setError('حجم GIF کمپین باید حداکثر ۴ مگابایت باشد.');
      return;
    }
    if ((!isGif && !ACCEPTED_TYPES.has(file.type)) || file.size > MAX_BYTES) {
      setError('تصویر باید JPEG، PNG، WebP یا AVIF و حداکثر ۱۰ مگابایت باشد.');
      return;
    }
    const body = new FormData();
    body.set('file', file);
    body.set('altText', altText.trim() || label);
    setPending(true);
    onPendingChange?.(true);
    setError(null);
    try {
      const response = await fetch(uploadUrl, { method: 'POST', body });
      const payload = (await response.json().catch(() => null)) as unknown;
      if (!response.ok) throw new Error(responseMessage(payload));
      const source = payload as Partial<SiteMedia> | null;
      if (!source?.id || !source.mimeType) throw new Error('پاسخ آپلود تصویر معتبر نیست.');
      onUploaded({
        id: source.id,
        url: typeof source.url === 'string' ? source.url : null,
        mimeType: source.mimeType,
        altText: typeof source.altText === 'string' ? source.altText : null,
      });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : responseMessage(null));
    } finally {
      setPending(false);
      onPendingChange?.(false);
    }
  }

  return (
    <div className="space-y-3">
      <div
        className={`relative overflow-hidden rounded-[var(--admin-radius-md)] border border-dashed border-[var(--admin-color-border-strong)] bg-[var(--admin-color-surface-subtle)] ${
          mediaFrame[aspect]
        }`}
      >
        {previewMedia?.url ? (
          <Image
            src={previewMedia.url}
            alt={previewMedia.altText ?? ''}
            fill
            unoptimized
            sizes="(min-width: 1024px) 34vw, 100vw"
            className={displayFit === 'contain' ? 'object-contain' : 'object-cover'}
          />
        ) : (
          <div className="grid h-full place-items-center p-6 text-center text-xs text-[var(--admin-color-muted)]">
            برای {label} تصویر بارگذاری کنید.
          </div>
        )}
      </div>
      {hint ? <p className="text-xs text-[var(--admin-color-muted)]">{hint}</p> : null}
      {error ? <Alert tone="danger">{error}</Alert> : null}
      <div className="flex flex-wrap gap-2">
        <label className="inline-flex min-h-9 cursor-pointer items-center justify-center rounded-[var(--admin-radius-md)] border border-[var(--admin-color-border)] bg-white px-3 text-xs font-semibold hover:border-[var(--admin-color-border-strong)]">
          {pending ? 'در حال آپلود…' : media ? 'جایگزینی تصویر' : 'انتخاب تصویر'}
          <input
            type="file"
            accept={`image/jpeg,image/png,image/webp,image/avif${allowCampaignGif ? ',image/gif' : ''}`}
            disabled={disabled || pending}
            onChange={(event) => void upload(event)}
            className="sr-only"
          />
        </label>
        {media && onClear ? (
          <Button variant="ghost" size="sm" disabled={disabled || pending} onClick={onClear}>
            حذف تصویر
          </Button>
        ) : null}
      </div>
    </div>
  );
}
