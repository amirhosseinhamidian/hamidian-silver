'use client';

import { useRouter } from 'next/navigation';
import { useTransition } from 'react';
import { AdminIcon } from '@/components/layout/admin-icon';
import { Button } from '@/components/ui/button';

export function ClubOperationsRefresh() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  return (
    <Button
      variant="outline"
      size="sm"
      loading={pending}
      leadingIcon={<AdminIcon name="pulse" className="size-4" />}
      onClick={() => startTransition(() => router.refresh())}
    >
      به‌روزرسانی
    </Button>
  );
}
