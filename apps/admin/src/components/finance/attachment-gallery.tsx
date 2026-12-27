'use client';

import Image from 'next/image';
import { useEffect, useRef, useState } from 'react';
import { AdminIcon } from '@/components/layout/admin-icon';
import { IconButton } from '@/components/ui/button';
import { Dialog, DialogTrigger } from '@/components/ui/dialog';
import { useLocalImagePreview } from '@/components/ui/use-local-image-preview';
import { AttachmentViewer } from './attachment-viewer';
import {
  attachmentFormats,
  isAttachmentImage,
  type Attachment,
  type AttachmentGroup,
} from './attachment-types';
import {
  canPreviewPrivateAttachment,
  privateAttachmentPath,
  usePrivateAttachmentPreview,
} from './use-private-attachment-preview';

export function AttachmentGallery({
  groups,
  scopeKey,
  disabled = false,
  compact = false,
}: {
  groups: readonly AttachmentGroup[];
  scopeKey: string;
  disabled?: boolean;
  compact?: boolean;
}) {
  if (!groups.some(({ items }) => items.length)) return null;
  return (
    <div key={scopeKey} className="space-y-3">
      {groups
        .filter(({ items }) => items.length)
        .map(({ id, title, items }) => (
          <section key={id} aria-label={title} className="space-y-2">
            {title && <h3 className="text-sm font-bold">{title}</h3>}
            <ul
              className={
                compact
                  ? 'flex flex-wrap gap-2'
                  : 'grid grid-cols-[repeat(auto-fill,minmax(min(100%,7rem),1fr))] gap-2'
              }
            >
              {items.map((item) => (
                <AttachmentThumbnail
                  key={item.source === 'saved' ? item.id + item.downloadPath : item.id}
                  item={item}
                  disabled={disabled}
                  compact={compact}
                />
              ))}
            </ul>
          </section>
        ))}
    </div>
  );
}

function AttachmentThumbnail({
  item,
  disabled,
  compact,
}: {
  item: Attachment;
  disabled: boolean;
  compact: boolean;
}) {
  const [visible, setVisible] = useState(false);
  const [failedUrl, setFailedUrl] = useState<string>();
  const tile = useRef<HTMLLIElement>(null);
  const saved = item.source === 'saved';
  const mimeType = saved ? item.mimeType : item.file.type;
  const path = saved ? privateAttachmentPath(item.downloadPath) : undefined;
  const canPreview = Boolean(path && canPreviewPrivateAttachment(path, mimeType));
  const localUrl = useLocalImagePreview(
    !saved && isAttachmentImage(mimeType) ? item.file : undefined,
  );
  const preview = usePrivateAttachmentPreview(path, mimeType, visible);
  const url = localUrl ?? (preview && 'url' in preview ? preview.url : undefined);
  const failed = Boolean((url && failedUrl === url) || (preview && 'failed' in preview));
  const loading = canPreview && visible && !preview;
  const kind = mimeType === 'application/pdf' || (saved && !canPreview) ? 'سند' : 'تصویر';

  useEffect(() => {
    const node = tile.current;
    if (!node || !canPreview || visible) return;
    if (typeof IntersectionObserver !== 'function') {
      let disposed = false;
      queueMicrotask(() => {
        if (!disposed) setVisible(true);
      });
      return () => {
        disposed = true;
      };
    }
    const observer = new IntersectionObserver((entries) => {
      if (entries.some(({ isIntersecting }) => isIntersecting)) {
        observer.disconnect();
        setVisible(true);
      }
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, [canPreview, visible]);

  const frame =
    'relative mx-auto grid place-items-center overflow-hidden rounded-[var(--admin-radius-md)] border border-[var(--admin-color-border)] bg-[var(--admin-color-surface-subtle)] ' +
    (compact ? 'size-14' : 'size-20');
  const format =
    mimeType && Object.hasOwn(attachmentFormats, mimeType)
      ? attachmentFormats[mimeType as keyof typeof attachmentFormats]
      : undefined;

  return (
    <li
      ref={tile}
      className={
        'min-w-0 space-y-1 rounded-[var(--admin-radius-md)] border border-[var(--admin-color-border)] text-center ' +
        (compact ? 'w-24 max-w-full p-1.5' : 'p-2')
      }
    >
      {url && !failed ? (
        <Dialog>
          <DialogTrigger asChild>
            <button
              type="button"
              aria-label={`مشاهدهٔ ${item.title}`}
              className={frame + ' cursor-zoom-in focus-visible:shadow-[var(--admin-focus-ring)]'}
            >
              <Image
                src={url}
                alt=""
                fill
                sizes={compact ? '56px' : '80px'}
                unoptimized
                className="object-contain"
                onError={() => setFailedUrl(url)}
              />
            </button>
          </DialogTrigger>
          <AttachmentViewer title={item.title} imageUrl={url} downloadPath={path} />
        </Dialog>
      ) : (
        <div className={frame}>
          <span
            className="grid place-items-center gap-0.5 text-xs text-[var(--admin-color-muted)]"
            role={loading ? 'status' : undefined}
          >
            <AdminIcon name="clipboard" className="size-5" />
            {loading ? 'در حال دریافت…' : (format ?? kind)}
          </span>
        </div>
      )}
      <p className="break-all text-xs font-semibold" dir="auto">
        {item.title}
      </p>
      <p className="text-xs text-[var(--admin-color-muted)]">
        {saved ? 'ثبت‌شده' : 'در انتظار ثبت'}
      </p>
      {failed && (
        <p className="text-xs" role="status">
          پیش‌نمایش در دسترس نیست.
        </p>
      )}
      {saved && path && (
        <a
          href={path}
          download
          aria-label={`دریافت فایل اصلی ${item.title}`}
          className="inline-flex min-h-8 items-center text-xs underline"
        >
          دریافت فایل اصلی
        </a>
      )}
      {!saved && (
        <div className="flex flex-wrap justify-center gap-1">
          <IconButton
            size="sm"
            variant="ghost"
            label={`جایگزینی ${item.title}`}
            disabled={disabled}
            onClick={item.onReplace}
          >
            <AdminIcon name="clipboard" className="size-4" />
          </IconButton>
          <IconButton
            size="sm"
            variant="ghost"
            label={`حذف ${item.title}`}
            disabled={disabled}
            onClick={item.onRemove}
          >
            <AdminIcon name="trash" className="size-4" />
          </IconButton>
        </div>
      )}
    </li>
  );
}
