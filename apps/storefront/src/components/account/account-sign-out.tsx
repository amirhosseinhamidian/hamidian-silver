'use client';

import * as DialogPrimitive from '@radix-ui/react-dialog';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { FiLogOut } from 'react-icons/fi';
import { readResponseError } from '@/components/account/account-types';
import { Button } from '@/components/ui/button';
import { notifyAuthenticationEnded } from '@/lib/auth/events';

export function AccountSignOut() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [logoutLoading, setLogoutLoading] = useState(false);
  const [logoutConfirmationOpen, setLogoutConfirmationOpen] = useState(false);

  async function confirmLogout() {
    if (logoutLoading) return;
    setLogoutLoading(true);
    setError(null);

    try {
      const response = await fetch('/api/auth/logout', { method: 'POST' });
      if (!response.ok) {
        setError(await readResponseError(response));
        return;
      }
      setLogoutConfirmationOpen(false);
      notifyAuthenticationEnded();
      router.push('/');
      router.refresh();
    } catch {
      setError('خروج از حساب انجام نشد. دوباره تلاش کنید.');
    } finally {
      setLogoutLoading(false);
    }
  }

  function requestLogout() {
    setError(null);
    setLogoutConfirmationOpen(true);
  }

  return (
    <div>
      <Button
        type="button"
        variant="ghost"
        onClick={requestLogout}
        className="text-[var(--sf-color-muted)]"
      >
        <FiLogOut aria-hidden="true" size={16} />
        خروج از حساب کاربری
      </Button>
      <DialogPrimitive.Root
        open={logoutConfirmationOpen}
        onOpenChange={(open) => !logoutLoading && setLogoutConfirmationOpen(open)}
      >
        <DialogPrimitive.Portal>
          <DialogPrimitive.Overlay className="fixed inset-0 z-[90] bg-black/45 backdrop-blur-[2px]" />
          <DialogPrimitive.Content
            dir="rtl"
            className="fixed left-1/2 top-1/2 z-[100] w-[min(27rem,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 rounded-[var(--sf-radius-lg)] border border-[var(--sf-color-border)] bg-[var(--sf-color-canvas)] p-6 shadow-2xl outline-none sm:p-8"
          >
            <DialogPrimitive.Title className="text-xl font-bold">
              خروج از حساب کاربری
            </DialogPrimitive.Title>
            <DialogPrimitive.Description className="mt-3 text-sm leading-7 text-[var(--sf-color-muted)]">
              آیا مطمئن هستید که می‌خواهید از حساب کاربری خود خارج شوید؟
            </DialogPrimitive.Description>

            {error ? (
              <p role="alert" className="mt-4 text-sm text-red-700">
                {error}
              </p>
            ) : null}

            <div className="mt-7 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
              <DialogPrimitive.Close asChild>
                <Button type="button" variant="outline" disabled={logoutLoading}>
                  انصراف
                </Button>
              </DialogPrimitive.Close>
              <Button type="button" loading={logoutLoading} onClick={() => void confirmLogout()}>
                تأیید خروج
              </Button>
            </div>
          </DialogPrimitive.Content>
        </DialogPrimitive.Portal>
      </DialogPrimitive.Root>
    </div>
  );
}
