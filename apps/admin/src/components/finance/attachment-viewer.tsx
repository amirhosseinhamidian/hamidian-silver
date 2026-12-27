'use client';

import Image from 'next/image';
import { useEffect, useRef, useState, type ReactElement } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTrigger } from '@/components/ui/dialog';
import { formatAdminInteger } from '@/lib/presentation/formatters';

export function AttachmentViewer({
  title,
  imageUrl,
  downloadPath,
  trigger,
}: {
  title: string;
  imageUrl: string;
  downloadPath?: string;
  trigger: ReactElement;
}) {
  const [open, setOpen] = useState(false);
  const stopListening = useRef<(() => void) | null>(null);

  useEffect(() => () => stopListening.current?.(), []);

  function changeOpen(next: boolean) {
    stopListening.current?.();
    stopListening.current = null;
    if (next) {
      function closeOnEscape(event: KeyboardEvent) {
        if (event.key !== 'Escape' || event.defaultPrevented) return;
        event.preventDefault();
        event.stopPropagation();
        changeOpen(false);
      }

      // Take Escape ownership before the new portal mounts and Radix moves focus.
      window.addEventListener('keydown', closeOnEscape, true);
      stopListening.current = () => window.removeEventListener('keydown', closeOnEscape, true);
    }
    setOpen(next);
  }

  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent title={title} size="lg">
        <AttachmentImage title={title} imageUrl={imageUrl} downloadPath={downloadPath} />
      </DialogContent>
    </Dialog>
  );
}

function AttachmentImage({
  title,
  imageUrl,
  downloadPath,
}: {
  title: string;
  imageUrl: string;
  downloadPath?: string;
}) {
  const [scale, setScale] = useState(100);
  const [failed, setFailed] = useState(false);
  const drag = useRef<{ id: number; x: number; y: number; left: number; top: number }>(null);

  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Button
          size="sm"
          variant="outline"
          aria-label="بزرگ‌نمایی"
          disabled={failed || scale === 300}
          onClick={() => setScale((value) => value + 50)}
        >
          +
        </Button>
        <Button
          size="sm"
          variant="outline"
          aria-label="کوچک‌نمایی"
          disabled={failed || scale === 100}
          onClick={() => setScale((value) => value - 50)}
        >
          −
        </Button>
        <Button
          size="sm"
          variant="ghost"
          disabled={failed || scale === 100}
          onClick={() => setScale(100)}
        >
          اندازهٔ اولیه
        </Button>
        <span className="text-sm tabular-nums" role="status">
          {formatAdminInteger(scale)}٪
        </span>
        {downloadPath && (
          <a className="ms-auto text-sm underline" href={downloadPath} download>
            دریافت فایل اصلی
          </a>
        )}
      </div>
      {failed ? (
        <p role="alert" className="text-sm">
          پیش‌نمایش تصویر در دسترس نیست.
        </p>
      ) : (
        <div
          role="region"
          aria-label="ناحیهٔ پیمایش تصویر"
          tabIndex={0}
          dir="ltr"
          className="h-[min(55dvh,36rem)] overflow-auto overscroll-contain rounded-[var(--admin-radius-md)] bg-[var(--admin-color-surface-subtle)] focus-visible:shadow-[var(--admin-focus-ring)]"
          style={{ cursor: scale > 100 ? 'grab' : undefined }}
          onPointerDown={(event) => {
            if (scale === 100 || event.pointerType !== 'mouse' || event.button !== 0) return;
            const viewport = event.currentTarget;
            drag.current = {
              id: event.pointerId,
              x: event.clientX,
              y: event.clientY,
              left: viewport.scrollLeft,
              top: viewport.scrollTop,
            };
            viewport.setPointerCapture(event.pointerId);
          }}
          onPointerMove={(event) => {
            const start = drag.current;
            if (start?.id !== event.pointerId) return;
            event.currentTarget.scrollLeft = start.left + start.x - event.clientX;
            event.currentTarget.scrollTop = start.top + start.y - event.clientY;
          }}
          onLostPointerCapture={() => {
            drag.current = null;
          }}
          onPointerUp={() => {
            drag.current = null;
          }}
          onPointerCancel={() => {
            drag.current = null;
          }}
        >
          <div className="relative select-none" style={{ width: `${scale}%`, height: `${scale}%` }}>
            <Image
              src={imageUrl}
              alt={title}
              fill
              unoptimized
              sizes="(max-width: 640px) 90vw, 720px"
              draggable={false}
              className="object-contain"
              onError={() => setFailed(true)}
            />
          </div>
        </div>
      )}
    </>
  );
}
