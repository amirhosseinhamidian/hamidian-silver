'use client';

import * as DialogPrimitive from '@radix-ui/react-dialog';
import type { ReactNode } from 'react';
import { FiSliders, FiX } from 'react-icons/fi';

import { buttonClassName } from '@/components/ui/button';

type CatalogFilterSheetProps = Readonly<{
  children: ReactNode;
  activeCount: number;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}>;

const persianNumber = new Intl.NumberFormat('fa-IR');

function fitVisualViewport(sheet: HTMLDivElement | null) {
  const viewport = window.visualViewport;
  if (!sheet || !viewport) return;

  function resize() {
    if (!sheet || !viewport || viewport.scale !== 1) return;
    sheet.style.setProperty('--filter-viewport-height', `${Math.floor(viewport.height)}px`);
    sheet.style.setProperty(
      '--filter-viewport-bottom',
      `${Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop)}px`,
    );
  }

  resize();
  viewport.addEventListener('resize', resize);
  viewport.addEventListener('scroll', resize);
  return () => {
    viewport.removeEventListener('resize', resize);
    viewport.removeEventListener('scroll', resize);
  };
}

export function CatalogFilterSheet({
  children,
  activeCount,
  open,
  onOpenChange,
}: CatalogFilterSheetProps) {
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Trigger asChild>
        <button type="button" className={buttonClassName({ variant: 'outline', size: 'md' })}>
          <FiSliders aria-hidden="true" size={16} />
          فیلتر
          {activeCount > 0 ? (
            <span className="text-xs text-[var(--sf-color-muted)]">
              ({persianNumber.format(activeCount)})
            </span>
          ) : null}
        </button>
      </DialogPrimitive.Trigger>

      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay
          className="
            fixed inset-0 z-[90] bg-black/35
            data-[state=closed]:animate-[sf-overlay-close_420ms_cubic-bezier(0.16,1,0.3,1)_forwards]
            data-[state=open]:animate-[sf-overlay-open_480ms_cubic-bezier(0.16,1,0.3,1)]
          "
        />
        <DialogPrimitive.Content
          ref={fitVisualViewport}
          data-catalog-filter-sheet=""
          className="
            fixed inset-x-0 bottom-[var(--filter-viewport-bottom,0px)] z-[100]
            grid h-[min(88dvh,var(--filter-viewport-height,88dvh))] grid-rows-[auto_minmax(0,1fr)]
            overflow-hidden
            rounded-t-[var(--sf-radius-md)] bg-[var(--sf-color-canvas)]
            data-[state=closed]:animate-[sf-sheet-close_560ms_cubic-bezier(0.16,1,0.3,1)_forwards]
            data-[state=open]:animate-[sf-sheet-open_640ms_cubic-bezier(0.16,1,0.3,1)]
            motion-reduce:animate-none
          "
        >
          <div
            className="
              z-10 flex items-center justify-between gap-4
              border-b border-[var(--sf-color-border)]
              bg-[var(--sf-color-canvas)] px-5 py-4
            "
          >
            <DialogPrimitive.Title className="text-lg font-medium">
              فیلتر محصولات
            </DialogPrimitive.Title>
            <DialogPrimitive.Close
              aria-label="بستن فیلترها"
              className="
                inline-flex size-10 items-center justify-center
                rounded-[var(--sf-radius-md)] border border-[var(--sf-color-border)]
              "
            >
              <FiX aria-hidden="true" size={21} />
            </DialogPrimitive.Close>
          </div>

          <DialogPrimitive.Description className="sr-only">
            گزینه‌ها را انتخاب کنید و برای به‌روزرسانی فهرست، فیلترها را اعمال کنید.
          </DialogPrimitive.Description>

          <div className="min-h-0 overflow-hidden px-5 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            {children}
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
