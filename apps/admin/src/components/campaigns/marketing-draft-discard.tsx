'use client';

import { useRouter } from 'next/navigation';
import { useId, useRef, useState, type FormEvent } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Dialog, DialogClose, DialogContent, DialogTrigger } from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/form-control';
import { FormField } from '@/components/ui/form-field';
import { campaignError } from '@/lib/campaigns/campaign-api-errors';

export function CampaignDraftDiscard({
  id,
  revision,
  listPath,
  onDismiss,
}: {
  id: string;
  revision: number;
  listPath: string;
  onDismiss?: () => void;
}) {
  const router = useRouter();
  const attempt = useRef<{ reason: string; requestId: string } | null>(null);
  const [open, setOpen] = useState(Boolean(onDismiss));
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const formId = useId();

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const reason = String(new FormData(event.currentTarget).get('reason') ?? '').trim();
    if (!reason) {
      setError('دلیل کنارگذاری را بنویسید.');
      return;
    }
    if (attempt.current?.reason !== reason)
      attempt.current = { reason, requestId: crypto.randomUUID() };
    setPending(true);
    setError('');
    try {
      const response = await fetch(`/api/campaigns/${id}`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...attempt.current, expectedRevision: revision }),
      });
      if (!response.ok) {
        setError(await campaignError(response));
        return;
      }
      setOpen(false);
      onDismiss?.();
      router.replace(listPath);
      router.refresh();
    } catch {
      setError('کنارگذاری پیش‌نویس ممکن نشد. دوباره تلاش کنید.');
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(value) => {
        if (pending) return;
        setOpen(value);
        setError('');
        if (!value) onDismiss?.();
      }}
    >
      {!onDismiss && (
        <DialogTrigger asChild>
          <Button variant="outline">کنارگذاری پیش‌نویس</Button>
        </DialogTrigger>
      )}
      <DialogContent
        title="کنارگذاری پیش‌نویس"
        aria-label="کنارگذاری پیش‌نویس"
        description="پیش‌نویس از فهرست خارج می‌شود و سابقهٔ عملیات برای ممیزی باقی می‌ماند."
        hideClose={pending}
        footer={
          <>
            <DialogClose asChild>
              <Button disabled={pending} variant="ghost">
                انصراف
              </Button>
            </DialogClose>
            <Button type="submit" form={formId} variant="danger" loading={pending}>
              تأیید کنارگذاری
            </Button>
          </>
        }
      >
        <form id={formId} onSubmit={(event) => void submit(event)} className="space-y-3">
          {error && <Alert tone="danger">{error}</Alert>}
          <FormField id={`${formId}-reason`} label="دلیل کنارگذاری" required>
            {(field) => (
              <Textarea {...field} name="reason" maxLength={500} required disabled={pending} />
            )}
          </FormField>
        </form>
      </DialogContent>
    </Dialog>
  );
}
