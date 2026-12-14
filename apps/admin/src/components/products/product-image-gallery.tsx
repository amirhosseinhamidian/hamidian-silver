'use client';

/* eslint-disable @next/next/no-img-element -- previews use object URLs and runtime media hosts. */
import { useEffect, useId, useState, type DragEvent, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Dialog, DialogClose, DialogContent, DialogTrigger } from '@/components/ui/dialog';
import {
  PRODUCT_IMAGE_LIMIT,
  selectProductImageFiles,
} from '@/lib/catalog/product-image-selection';
import { formatAdminInteger } from '@/lib/presentation/formatters';
import { ADMIN_IMAGE_TYPES } from '@/lib/security/media-upload';
import { cn } from '@/lib/ui/cn';
import type { ProductImageUploadStatus } from './use-product-image-uploads';

export type ProductImageEntry = Readonly<{
  id: string;
  name: string;
  altText?: string;
  url?: string | null;
  file?: File;
  primary?: boolean;
  replacing?: boolean;
  saved?: boolean;
  error?: string;
  upload?: ProductImageUploadStatus;
  orderGroup?: 'saved' | 'pending';
}>;

const imageDragType = 'application/x-hamidian-gallery-image';

function useLocalPreview(file: File | undefined) {
  const [preview, setPreview] = useState<{ file: File; url: string }>();
  useEffect(() => {
    if (!file || typeof URL.createObjectURL !== 'function') return;
    const url = URL.createObjectURL(file);
    let disposed = false;
    queueMicrotask(() => {
      if (!disposed) setPreview({ file, url });
    });
    return () => {
      disposed = true;
      URL.revokeObjectURL(url);
    };
  }, [file]);
  return preview?.file === file ? preview?.url : undefined;
}

function ImagePreview({
  src,
  alt,
  large = false,
}: Readonly<{ src?: string | null; alt: string; large?: boolean }>) {
  const [failedSrc, setFailedSrc] = useState<string>();
  if (!src || failedSrc === src) {
    return (
      <span className="grid h-full min-h-24 place-items-center px-2 text-center text-xs text-[var(--admin-color-muted)]">
        پیش‌نمایش در دسترس نیست
      </span>
    );
  }
  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailedSrc(src)}
      className={
        large ? 'mx-auto max-h-[60dvh] w-full object-contain' : 'h-full w-full object-contain'
      }
    />
  );
}

function GalleryImage({
  entry,
  index,
  disabled,
  onReplace,
  actions,
  details,
  positionActions,
  drag,
  onRemove,
  onUploadRetry,
  onUploadStop,
}: Readonly<{
  entry: ProductImageEntry;
  index: number;
  disabled: boolean;
  onReplace: (file: File) => void;
  actions?: ReactNode;
  details?: ReactNode;
  positionActions?: ReactNode;
  drag?: Readonly<{
    onStart: (event: DragEvent) => void;
    onEnd: () => void;
    onOver: (event: DragEvent) => void;
    onDrop: (event: DragEvent) => void;
  }>;
  onRemove?: () => void;
  onUploadRetry?: () => void;
  onUploadStop?: () => void;
}>) {
  const replaceId = useId();
  const preview = useLocalPreview(entry.file);
  const src = entry.file ? preview : entry.url;
  const alt = entry.altText ?? entry.name;
  const [replacementError, setReplacementError] = useState('');
  const replace = (file: File) => {
    const validation = selectProductImageFiles([file], 1);
    if (validation.rejected.length) {
      setReplacementError(`${file.name} · ${validation.rejected[0]!.error}`);
      return;
    }
    setReplacementError('');
    onReplace(file);
  };

  return (
    <li
      onDragOver={drag?.onOver}
      onDrop={drag?.onDrop}
      className="min-w-0 overflow-hidden rounded-[var(--admin-radius-md)] border border-[var(--admin-color-border)] bg-[var(--admin-color-surface)]"
    >
      <Dialog>
        <DialogTrigger asChild>
          <button
            type="button"
            aria-label={`${entry.saved ? 'جزئیات و ویرایش' : 'نمایش بزرگ'} ${entry.name}`}
            className="relative block aspect-square w-full bg-[var(--admin-color-surface-subtle)] focus-visible:outline focus-visible:-outline-offset-2 focus-visible:outline-[var(--admin-color-primary)]"
          >
            <ImagePreview src={src} alt={alt} />
            <span
              aria-label={`ترتیب ${formatAdminInteger(index + 1)}`}
              className="absolute start-2 top-2 rounded bg-white px-2 py-1 text-[11px] font-bold text-slate-800 shadow"
            >
              {formatAdminInteger(index + 1)}
            </span>
            {entry.primary ? (
              <span className="absolute end-2 top-2 rounded bg-white px-2 py-1 text-[11px] font-bold text-slate-800 shadow">
                تصویر اصلی
              </span>
            ) : null}
            <span className="absolute bottom-2 start-2 rounded bg-slate-950/75 px-2 py-1 text-[11px] font-bold text-white">
              {entry.saved ? 'نمایش و جزئیات' : 'نمایش بزرگ'}
            </span>
          </button>
        </DialogTrigger>
        <DialogContent
          title={`تصویر ${formatAdminInteger(index + 1)}`}
          description={<bdi>{entry.name}</bdi>}
          size="lg"
          footer={
            <DialogClose asChild>
              <Button type="button" variant="outline">
                بستن پیش‌نمایش
              </Button>
            </DialogClose>
          }
        >
          <div className="min-h-24 rounded-[var(--admin-radius-md)] bg-[var(--admin-color-surface-subtle)]">
            <ImagePreview src={src} alt={alt} large />
          </div>
          {details}
        </DialogContent>
      </Dialog>
      <div className="space-y-2 p-2.5">
        <p dir="auto" title={entry.name} className="truncate text-xs font-semibold">
          {entry.name}
        </p>
        {entry.replacing ? (
          <p className="text-xs text-[var(--admin-color-muted)]">جایگزین انتخاب شده است.</p>
        ) : null}
        {positionActions ? (
          <div className="flex flex-wrap items-center gap-1">
            {drag ? (
              <span
                draggable
                onDragStart={drag.onStart}
                onDragEnd={drag.onEnd}
                className="cursor-grab rounded px-2 py-1 text-xs text-[var(--admin-color-muted)]"
              >
                ⠿ بکشید
              </span>
            ) : null}
            {positionActions}
          </div>
        ) : null}
        <div className="flex flex-wrap items-center gap-1">
          <label
            htmlFor={replaceId}
            className={cn(
              'inline-flex min-h-8 items-center rounded px-2 text-xs font-bold focus-within:outline focus-within:outline-[var(--admin-color-primary)]',
              disabled
                ? 'opacity-50'
                : 'cursor-pointer hover:bg-[var(--admin-color-surface-subtle)]',
            )}
          >
            جایگزینی
            <input
              id={replaceId}
              aria-label={`جایگزینی ${entry.name}`}
              type="file"
              accept={ADMIN_IMAGE_TYPES.join(',')}
              className="sr-only"
              disabled={disabled}
              onChange={(event) => {
                const file = event.currentTarget.files?.[0];
                event.currentTarget.value = '';
                if (file) replace(file);
              }}
            />
          </label>
          {actions}
          {onRemove ? (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={disabled}
              aria-label={`حذف ${entry.name}`}
              onClick={onRemove}
            >
              حذف
            </Button>
          ) : null}
        </div>
        {entry.upload?.state === 'uploading' ? (
          <div className="flex flex-wrap items-center gap-1">
            <p role="status" className="text-xs">
              در حال بارگذاری
            </p>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={onUploadStop}
              aria-label={`توقف بارگذاری ${entry.name}`}
            >
              توقف
            </Button>
          </div>
        ) : null}
        {entry.upload?.state === 'ready' ? (
          <p role="status" className="text-xs text-[var(--admin-color-muted)]">
            آمادهٔ ذخیره
          </p>
        ) : null}
        {entry.upload?.state === 'failed' ? (
          <div>
            <p role="alert" className="break-words text-xs text-[var(--admin-color-danger)]">
              {entry.upload.error}
            </p>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={disabled}
              onClick={onUploadRetry}
              aria-label={`تلاش دوباره برای ${entry.name}`}
            >
              تلاش دوباره
            </Button>
          </div>
        ) : null}
        {replacementError || entry.error ? (
          <p role="alert" className="break-words text-xs text-[var(--admin-color-danger)]">
            {replacementError || entry.error}
          </p>
        ) : null}
      </div>
    </li>
  );
}

export function ProductImageGallery({
  id,
  entries,
  onAdd,
  onReplace,
  onMove,
  onMakePrimary,
  onRemove,
  onUploadRetry,
  onUploadStop,
  actions,
  details,
  children,
  description,
  disabled = false,
}: Readonly<{
  id?: string;
  entries: readonly ProductImageEntry[];
  onAdd: (files: readonly File[]) => void;
  onReplace: (id: string, file: File) => void;
  onMove?: (id: string, targetId: string) => void;
  onMakePrimary?: (id: string) => void;
  onRemove?: (id: string) => void;
  onUploadRetry?: (id: string) => void;
  onUploadStop?: (id: string) => void;
  actions?: (entry: ProductImageEntry, index: number) => ReactNode;
  details?: (entry: ProductImageEntry) => ReactNode;
  children?: ReactNode;
  description?: string;
  disabled?: boolean;
}>) {
  const inputId = useId();
  const [dragging, setDragging] = useState(false);
  const [draggedId, setDraggedId] = useState('');
  const [rejected, setRejected] = useState<{ name: string; error: string }[]>([]);
  const remaining = Math.max(0, PRODUCT_IMAGE_LIMIT - entries.length);

  function add(files: readonly File[]) {
    if (disabled || files.length === 0) return;
    const selection = selectProductImageFiles(files, remaining);
    setRejected(selection.rejected);
    if (selection.accepted.length) onAdd(selection.accepted);
  }

  function drop(event: DragEvent) {
    if (!event.dataTransfer.types.includes('Files')) return;
    event.preventDefault();
    setDragging(false);
    add(Array.from(event.dataTransfer.files));
  }

  return (
    <Card id={id} tabIndex={id ? -1 : undefined} title="تصاویر محصول" description={description}>
      <label
        htmlFor={inputId}
        onDragOver={(event) => {
          if (!event.dataTransfer.types.includes('Files')) return;
          event.preventDefault();
          event.dataTransfer.dropEffect = disabled || !remaining ? 'none' : 'copy';
          if (!disabled && remaining > 0) setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={drop}
        className={cn(
          'block rounded-[var(--admin-radius-md)] border border-dashed p-4 text-center focus-within:outline focus-within:outline-[var(--admin-color-primary)]',
          !remaining || disabled ? 'opacity-60' : 'cursor-pointer',
          dragging
            ? 'border-[var(--admin-color-primary)] bg-[var(--admin-color-info-soft)]'
            : 'border-[var(--admin-color-border-strong)] bg-[var(--admin-color-surface-subtle)]',
        )}
      >
        <strong className="block text-sm">
          {remaining ? 'انتخاب تصویر از دستگاه یا رها کردن فایل' : 'ظرفیت گالری تکمیل است'}
        </strong>
        <span className="mt-1 block text-xs text-[var(--admin-color-muted)]">
          JPEG، PNG، WebP یا AVIF، حداکثر ۱۰ مگابایت برای هر فایل
        </span>
        <input
          id={inputId}
          type="file"
          multiple
          accept={ADMIN_IMAGE_TYPES.join(',')}
          className="sr-only"
          aria-label="انتخاب تصاویر محصول از دستگاه"
          disabled={!remaining || disabled}
          onChange={(event) => {
            const files = Array.from(event.currentTarget.files ?? []);
            event.currentTarget.value = '';
            add(files);
          }}
        />
      </label>
      <p role="status" className="mt-2 text-xs text-[var(--admin-color-muted)]">
        {formatAdminInteger(entries.length)} از {formatAdminInteger(PRODUCT_IMAGE_LIMIT)} تصویر
      </p>
      {rejected.length ? (
        <ul
          role="alert"
          aria-label="خطاهای انتخاب تصویر"
          className="mt-3 space-y-1 break-words text-xs text-[var(--admin-color-danger)]"
        >
          {rejected.map(({ name, error }, index) => (
            <li key={`${name}-${index}`}>
              <bdi>{name}</bdi> · {error}
            </li>
          ))}
        </ul>
      ) : null}
      {entries.length ? (
        <ol
          aria-label="گالری تصاویر محصول"
          className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4"
        >
          {entries.map((entry, index) => {
            const dragged = entries.find(({ id }) => id === draggedId);
            const sortable = Boolean(
              onMove &&
              entries.some((item) => item.id !== entry.id && item.orderGroup === entry.orderGroup),
            );
            const acceptsDrag = (event: DragEvent) =>
              !disabled &&
              dragged &&
              dragged.id !== entry.id &&
              dragged.orderGroup === entry.orderGroup &&
              event.dataTransfer.types.includes(imageDragType);
            return (
              <GalleryImage
                key={entry.id}
                entry={entry}
                index={index}
                disabled={disabled}
                onReplace={(file) => onReplace(entry.id, file)}
                actions={actions?.(entry, index)}
                details={details?.(entry)}
                onRemove={onRemove ? () => onRemove(entry.id) : undefined}
                onUploadRetry={onUploadRetry ? () => onUploadRetry(entry.id) : undefined}
                onUploadStop={onUploadStop ? () => onUploadStop(entry.id) : undefined}
                positionActions={
                  onMove || onMakePrimary ? (
                    <>
                      {onMove
                        ? ([-1, 1] as const).map((step) => {
                            const target = entries[index + step];
                            const label = step < 0 ? 'قبلی' : 'بعدی';
                            return (
                              <Button
                                key={step}
                                type="button"
                                variant="ghost"
                                size="sm"
                                aria-label={`جابه‌جایی ${entry.name} به جایگاه ${label}`}
                                disabled={
                                  disabled || !target || target.orderGroup !== entry.orderGroup
                                }
                                onClick={() => target && onMove(entry.id, target.id)}
                              >
                                {label}
                              </Button>
                            );
                          })
                        : null}
                      {onMakePrimary && entry.orderGroup !== 'pending' && !entry.primary ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          disabled={disabled}
                          aria-label={`اصلی کردن ${entry.name}`}
                          onClick={() => onMakePrimary(entry.id)}
                        >
                          اصلی
                        </Button>
                      ) : null}
                    </>
                  ) : undefined
                }
                drag={
                  sortable && !disabled
                    ? {
                        onStart: (event) => {
                          event.dataTransfer.setData(imageDragType, entry.id);
                          event.dataTransfer.effectAllowed = 'move';
                          setDraggedId(entry.id);
                        },
                        onEnd: () => setDraggedId(''),
                        onOver: (event) => {
                          if (!acceptsDrag(event)) return;
                          event.preventDefault();
                          event.dataTransfer.dropEffect = 'move';
                        },
                        onDrop: (event) => {
                          if (
                            !acceptsDrag(event) ||
                            event.dataTransfer.getData(imageDragType) !== draggedId
                          )
                            return;
                          event.preventDefault();
                          onMove?.(draggedId, entry.id);
                          setDraggedId('');
                        },
                      }
                    : undefined
                }
              />
            );
          })}
        </ol>
      ) : (
        <p className="mt-4 text-sm text-[var(--admin-color-muted)]">هنوز تصویری انتخاب نشده است.</p>
      )}
      {children}
    </Card>
  );
}
