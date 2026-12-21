'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';

export function OperationsCopyButton({ value, label }: { value: string; label: string }) {
  const [message, setMessage] = useState('');
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setMessage('کپی شد');
    } catch {
      setMessage('کپی نشد. متن را انتخاب و دستی کپی کنید.');
    }
  }
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <Button onClick={copy} variant="outline" size="sm" aria-label={label}>
        {label}
      </Button>
      <span role="status" className="text-xs text-[var(--admin-color-muted)]">
        {message}
      </span>
    </span>
  );
}

export function PrintPurchaseListButton() {
  return (
    <Button size="sm" variant="outline" onClick={() => window.print()}>
      چاپ فهرست
    </Button>
  );
}
