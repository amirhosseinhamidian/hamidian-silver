'use client';

import Image from 'next/image';
import { useState } from 'react';
import { AdminIcon } from '@/components/layout/admin-icon';

export function OrderItemThumbnail({ imageUrl }: { imageUrl: string | null }) {
  const [failed, setFailed] = useState(false);

  return (
    <span className="relative grid size-11 shrink-0 place-items-center overflow-hidden rounded-md border border-[var(--admin-color-border)] bg-[var(--admin-color-surface-subtle)] text-[var(--admin-color-muted)]">
      {imageUrl && !failed ? (
        <Image
          src={imageUrl}
          alt=""
          sizes="44px"
          fill
          unoptimized
          className="object-contain"
          onError={() => setFailed(true)}
        />
      ) : (
        <AdminIcon name="products" className="size-4" />
      )}
    </span>
  );
}
