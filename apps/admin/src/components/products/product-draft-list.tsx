'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import type { components } from '@hamidian/contracts';
import { Alert } from '@/components/ui/alert';
import { Button, ButtonLink } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { draftPath } from '@/lib/catalog/product-form-draft';
import { deleteLocalProductDraft } from '@/lib/catalog/product-form-draft-local';

type Summary = components['schemas']['ProductFormDraftSummaryDto'];

export function ProductDraftList({
  drafts,
  ownerId,
}: {
  drafts: readonly Summary[];
  ownerId: string;
}) {
  const router = useRouter();
  const [selected, setSelected] = useState<Summary>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');

  async function remove() {
    if (!selected || pending) return;
    setPending(true);
    setError('');
    try {
      const response = await fetch(`${draftPath(selected.id)}?version=${selected.version}`, {
        method: 'DELETE',
      });
      if (!response.ok)
        throw new Error('پیش‌نویس حذف نشد. ممکن است نسخهٔ جدیدتری وجود داشته باشد.');
      await deleteLocalProductDraft(ownerId, selected.id).catch(() => undefined);
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'حذف پیش‌نویس انجام نشد.');
    } finally {
      setPending(false);
      setSelected(undefined);
    }
  }

  return (
    <>
      {error ? <Alert tone="danger">{error}</Alert> : null}
      <Card>
        {drafts.length ? (
          <ul className="divide-y divide-[var(--admin-color-border)]">
            {drafts.map((draft) => (
              <li key={draft.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <p className="break-words font-semibold">{draft.title}</p>
                  <time className="text-sm" dateTime={draft.updatedAt}>
                    {new Date(draft.updatedAt).toLocaleString('fa-IR', { timeZone: 'Asia/Tehran' })}
                  </time>
                </div>
                <div className="flex flex-wrap gap-2">
                  <ButtonLink size="sm" href={`/products/new?draft=${draft.id}`}>
                    ادامهٔ ثبت
                  </ButtonLink>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={pending}
                    onClick={() => setSelected(draft)}
                  >
                    حذف
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p>پیش‌نویس ذخیره‌شده‌ای برای ادامهٔ ثبت وجود ندارد.</p>
        )}
      </Card>
      <Dialog
        open={!!selected}
        onOpenChange={(open) => {
          if (!open && !pending) setSelected(undefined);
        }}
      >
        <DialogContent
          title="حذف پیش‌نویس؟"
          description={selected?.title ?? ''}
          footer={
            <>
              <Button
                type="button"
                variant="outline"
                disabled={pending}
                onClick={() => setSelected(undefined)}
              >
                انصراف
              </Button>
              <Button
                type="button"
                variant="danger"
                loading={pending}
                onClick={() => void remove()}
              >
                حذف پیش‌نویس
              </Button>
            </>
          }
        />
      </Dialog>
    </>
  );
}
