'use client';

import Image from 'next/image';
import { useEffect, useRef, useState } from 'react';
import { AttachmentViewer } from '@/components/finance/attachment-viewer';
import { AdminIcon } from '@/components/layout/admin-icon';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTrigger } from '@/components/ui/dialog';
import { useLocalImagePreview } from '@/components/ui/use-local-image-preview';
import { ADMIN_MEDIA_UPLOAD_LIMIT_BYTES } from '@/lib/security/media-upload';

const acceptedTypes = ['image/jpeg', 'image/png', 'image/webp'];

type SocialImageFieldProps = Readonly<{
  id: string;
  file: File | null;
  imageLabel: string;
  uploadedLabel: string;
  documentPreview?: boolean;
  required?: boolean;
  fieldError?: string;
  onSelect: (file: File, signal: AbortSignal) => void | Promise<void>;
  onRemove: () => void;
}>;

export function SocialImageField({
  id,
  file,
  imageLabel,
  uploadedLabel,
  documentPreview = false,
  required = false,
  fieldError,
  onSelect,
  onRemove,
}: SocialImageFieldProps) {
  const label = `آپلود ${imageLabel}`;
  const input = useRef<HTMLInputElement>(null);
  const choice = useRef<AbortController | null>(null);
  const url = useLocalImagePreview(file ?? undefined);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState<File | null>(null);
  const thumbnail = url && (
    <Button
      variant="outline"
      aria-label={`مشاهدهٔ ${imageLabel}`}
      className="relative size-[60px] shrink-0 overflow-hidden p-0"
    >
      <span className="relative block size-[60px]">
        <Image
          src={url}
          alt=""
          fill
          sizes="60px"
          unoptimized
          className={documentPreview ? 'object-contain' : 'object-cover'}
        />
      </span>
    </Button>
  );

  useEffect(() => () => choice.current?.abort(), []);

  async function select(next: File) {
    setError('');
    setRetry(null);
    if (!acceptedTypes.includes(next.type) || next.size === 0) {
      setError('یک تصویر معتبر با فرمت JPEG، PNG یا WebP انتخاب کنید.');
      return;
    }
    if (next.size > ADMIN_MEDIA_UPLOAD_LIMIT_BYTES) {
      setError('اندازهٔ تصویر نباید از ۱۰ مگابایت بیشتر باشد.');
      return;
    }
    const controller = new AbortController();
    choice.current = controller;
    setPending(true);
    try {
      await onSelect(next, controller.signal);
    } catch (issue) {
      if (!controller.signal.aborted) {
        setError(issue instanceof Error ? issue.message : 'بارگذاری تصویر انجام نشد.');
        setRetry(next);
      }
    } finally {
      if (!controller.signal.aborted) {
        choice.current = null;
        setPending(false);
      }
    }
  }

  return (
    <div role="group" aria-labelledby={id + '-label'} className="min-w-0 space-y-2">
      <p id={id + '-label'} className="text-sm font-semibold text-[var(--admin-color-ink)]">
        {label}
        {required && (
          <span aria-hidden="true" className="text-[var(--admin-color-danger)]">
            {' '}
            *
          </span>
        )}
      </p>
      <input
        ref={input}
        id={id}
        aria-label={label}
        type="file"
        accept={acceptedTypes.join(',')}
        disabled={pending}
        hidden
        onChange={(event) => {
          const selected = event.currentTarget.files?.[0];
          event.currentTarget.value = '';
          if (selected) void select(selected);
        }}
      />
      {file ? (
        <div className="flex items-center gap-2">
          {url &&
            thumbnail &&
            (documentPreview ? (
              <AttachmentViewer title={imageLabel} imageUrl={url} trigger={thumbnail} />
            ) : (
              <Dialog>
                <DialogTrigger asChild>{thumbnail}</DialogTrigger>
                <DialogContent title={imageLabel} size="lg">
                  <div className="relative h-[min(60dvh,34rem)]">
                    <Image
                      src={url}
                      alt={imageLabel}
                      fill
                      sizes="75vw"
                      unoptimized
                      className="object-contain"
                    />
                  </div>
                </DialogContent>
              </Dialog>
            ))}
          <Button
            variant="ghost"
            size="sm"
            aria-label={`حذف ${imageLabel}`}
            className="size-8 p-0"
            onClick={() => {
              setError('');
              setRetry(null);
              onRemove();
              requestAnimationFrame(() => document.getElementById(id + '-choose')?.focus());
            }}
          >
            <AdminIcon name="trash" className="size-4" />
          </Button>
          <span role="status" className="text-xs text-[var(--admin-color-muted)]">
            {uploadedLabel}
          </span>
        </div>
      ) : (
        <Button
          id={id + '-choose'}
          variant="outline"
          size="sm"
          loading={pending}
          onClick={() => input.current?.click()}
        >
          {pending ? 'در حال بارگذاری…' : 'انتخاب تصویر'}
        </Button>
      )}
      <p className="text-xs text-[var(--admin-color-muted)]">JPEG، PNG یا WebP تا ۱۰ مگابایت</p>
      {(fieldError || error) && <Alert tone="danger">{fieldError || error}</Alert>}
      {retry && !pending && (
        <Button variant="outline" size="sm" onClick={() => void select(retry)}>
          تلاش مجدد برای بارگذاری
        </Button>
      )}
    </div>
  );
}
