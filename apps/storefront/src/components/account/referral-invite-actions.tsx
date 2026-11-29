'use client';

import * as Dialog from '@radix-ui/react-dialog';
import Image from 'next/image';
import encodeQR from 'qr';
import { useState } from 'react';
import { Button, buttonClassName } from '@/components/ui/button';
import { Textarea } from '@/components/ui/form-control';
import { referralInviteText, referralInviteUrl } from '@/lib/referrals/share';

type Feedback = { kind: 'error' | 'success'; message: string };

function InviteFeedback({ feedback }: { feedback: Feedback | null }) {
  if (!feedback) return null;
  return feedback.kind === 'error' ? (
    <p role="alert" className="rounded-sm border border-red-200 bg-red-50 p-3 text-sm text-red-800">
      {feedback.message}
    </p>
  ) : (
    <p role="status" className="text-sm">
      {feedback.message}
    </p>
  );
}

export function ReferralInviteActions({ code, origin }: { code: string; origin: string }) {
  const [open, setOpen] = useState(false);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const link = referralInviteUrl(code, origin);
  const message = referralInviteText(code, link);
  const secureLink = link.startsWith('https://');
  const smsSeparator =
    typeof navigator !== 'undefined' && /iPhone|iPad|iPod/.test(navigator.userAgent) ? '&' : '?';

  async function copy(value: string, confirmation: string) {
    setFeedback(null);
    try {
      await navigator.clipboard.writeText(value);
      setFeedback({ kind: 'success', message: confirmation });
    } catch {
      setOpen(true);
      setFeedback({
        kind: 'error',
        message: 'کپی خودکار انجام نشد. کد یا متن دعوت را از کادر انتخاب و کپی کنید.',
      });
    }
  }

  async function share() {
    setFeedback(null);
    const data = { text: message };
    if (navigator.share && (!navigator.canShare || navigator.canShare(data))) {
      try {
        await navigator.share(data);
        return;
      } catch (error) {
        if (error instanceof Error && error.name === 'AbortError') return;
      }
    }
    await copy(message, 'متن دعوت کپی شد و آمادهٔ ارسال است.');
  }

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        setFeedback(null);
      }}
    >
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" onClick={() => void copy(code, 'کد معرفی کپی شد.')}>
          کپی کد معرفی
        </Button>
        <Button variant="outline" onClick={() => void copy(link, 'لینک معرفی کپی شد.')}>
          کپی لینک معرفی
        </Button>
        <Button onClick={() => void share()}>اشتراک‌گذاری دعوت</Button>
        <Dialog.Trigger asChild>
          <Button variant="outline">متن دعوت و QR</Button>
        </Dialog.Trigger>
      </div>
      {!open && <InviteFeedback feedback={feedback} />}
      {open && (
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-[90] bg-black/45 backdrop-blur-[2px]" />
          <Dialog.Content
            dir="rtl"
            className="fixed left-1/2 top-1/2 z-[91] grid max-h-[85dvh] w-[calc(100%_-_2rem)] max-w-lg -translate-x-1/2 -translate-y-1/2 gap-4 overflow-y-auto rounded-[var(--sf-radius-md)] bg-white p-5 shadow-lg sm:p-6"
          >
            <Dialog.Title className="text-xl font-bold">متن دعوت و QR</Dialog.Title>
            <Dialog.Description className="text-sm leading-6 text-[var(--sf-color-muted)]">
              متن را برای دوستتان بفرستید یا از او بخواهید QR را با دوربین گوشی باز کند.
            </Dialog.Description>
            {secureLink ? (
              <Image
                unoptimized
                alt="QR لینک دعوت به باشگاه مشتریان"
                width={252}
                height={252}
                className="mx-auto size-48 max-w-full object-contain sm:size-56"
                style={{ imageRendering: 'pixelated' }}
                src={encodeQR(link, 'data-url', { border: 4, scale: 6 })}
              />
            ) : (
              <p role="alert" className="text-sm text-red-800">
                برای نمایش QR، آدرس فروشگاه باید با HTTPS باز شود.
              </p>
            )}
            <div className="space-y-2">
              <label htmlFor="referral-invite-text" className="block text-sm font-semibold">
                متن آمادهٔ دعوت
              </label>
              <Textarea id="referral-invite-text" readOnly value={message} rows={5} />
            </div>
            <InviteFeedback feedback={feedback} />
            <div className="flex flex-wrap gap-2">
              <Button onClick={() => void copy(message, 'متن دعوت کپی شد.')}>کپی متن کامل</Button>
              <a
                className={buttonClassName({ variant: 'outline' })}
                href={`sms:${smsSeparator}body=${encodeURIComponent(message)}`}
              >
                پیامک
              </a>
              <a
                className={buttonClassName({ variant: 'outline' })}
                href={`https://wa.me/?text=${encodeURIComponent(message)}`}
                target="_blank"
                rel="noreferrer"
              >
                واتس‌اپ
              </a>
              <Dialog.Close asChild>
                <Button variant="ghost">بستن</Button>
              </Dialog.Close>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      )}
    </Dialog.Root>
  );
}
