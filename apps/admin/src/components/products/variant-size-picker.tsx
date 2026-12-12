'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import type { CatalogSize } from '@/lib/catalog/catalog-model';

export function VariantSizePicker({
  choices,
  disabled,
  onAdd,
}: Readonly<{
  choices: readonly CatalogSize[];
  disabled: boolean;
  onAdd: (sizeIds: readonly string[]) => void;
}>) {
  const [marked, setMarked] = useState<string[]>([]);
  const selected = choices.filter(({ id }) => marked.includes(id)).map(({ id }) => id);

  return (
    <fieldset className="mt-4 space-y-3 rounded-[var(--admin-radius-md)] border border-[var(--admin-color-border)] p-3">
      <legend className="px-1 text-sm font-bold">افزودن چند سایز</legend>
      {choices.length ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {choices.map(({ id, label }) => (
            <Checkbox
              key={id}
              label={`انتخاب سایز ${label}`}
              checked={marked.includes(id)}
              disabled={disabled}
              onChange={(event) => {
                const checked = event.currentTarget.checked;
                setMarked((current) =>
                  checked ? [...current, id] : current.filter((value) => value !== id),
                );
              }}
            />
          ))}
        </div>
      ) : (
        <p className="text-sm text-[var(--admin-color-muted)]">
          سایز فعال دیگری در این گروه موجود نیست.
        </p>
      )}
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={disabled || !selected.length}
        onClick={() => {
          onAdd(selected);
          setMarked([]);
        }}
      >
        افزودن سایزهای انتخاب‌شده
      </Button>
    </fieldset>
  );
}
