'use client';

import { useId, useRef, useState } from 'react';

import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Textarea } from '@/components/ui/form-control';
import { FormField } from '@/components/ui/form-field';
import type { ProductAttributePreview } from '@/lib/catalog/product-attribute-preview';
import { formatAdminInteger } from '@/lib/presentation/formatters';

type QuickRow = Extract<ProductAttributePreview, { ok: true }>['rows'][number];

const statusLabels: Record<QuickRow['status'], string> = {
  add: 'قابل افزودن',
  replace: 'جایگزینی',
  same: 'بدون تغییر',
  unknown: 'ناشناخته',
  duplicate: 'تکراری',
  invalid: 'ناسازگار',
};

export function ProductAttributeQuickInput({
  disabled,
  preview,
  onApply,
}: Readonly<{
  disabled: boolean;
  preview: (text: string) => ProductAttributePreview;
  onApply: (rows: readonly QuickRow[]) => void;
}>) {
  const titleId = useId();
  const previewButton = useRef<HTMLButtonElement>(null);
  const [text, setText] = useState('');
  const [snapshot, setSnapshot] = useState<Extract<ProductAttributePreview, { ok: true }> | null>(
    null,
  );
  const [selected, setSelected] = useState<readonly number[]>([]);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const selectedRows =
    snapshot?.rows.filter(({ line, change }) => change && selected.includes(line)) ?? [];
  const newTextCount = selectedRows.filter(
    ({ change }) => change?.kind === 'text' && !change.id,
  ).length;
  const overLimit = newTextCount > Math.max(0, snapshot?.freeTextSlots ?? 0);
  const optionalTextLines =
    snapshot?.rows
      .filter(({ change, status }) => change?.kind === 'text' && status === 'unknown')
      .map(({ line }) => line) ?? [];

  function review() {
    setError('');
    setMessage('');
    const next = preview(text);
    if (!next.ok) {
      setError(next.message);
      setSnapshot(null);
      return;
    }
    setSnapshot(next);
    setSelected(next.rows.filter(({ status }) => status === 'add').map(({ line }) => line));
  }

  function apply() {
    if (!snapshot || selectedRows.length === 0 || overLimit) return;
    const latest = preview(text);
    if (JSON.stringify(snapshot) !== JSON.stringify(latest)) {
      setSnapshot(null);
      setError('ویژگی‌های فرم، دسته یا تعریف‌ها تغییر کرده‌اند. دوباره پیش‌نمایش بگیرید.');
      previewButton.current?.focus();
      return;
    }
    onApply(selectedRows);
    setSnapshot(null);
    setMessage(`${formatAdminInteger(selectedRows.length)} تغییر در فرم اعمال شد.`);
    previewButton.current?.focus();
  }

  return (
    <details className="rounded-[var(--admin-radius-md)] border border-[var(--admin-color-border)] bg-[var(--admin-color-surface-subtle)] p-4">
      <summary className="cursor-pointer text-sm font-bold">ورود سریع ویژگی‌ها</summary>
      <div className="mt-4 space-y-3">
        <FormField
          id="product-attributes-quick-input"
          label="متن ویژگی‌ها"
          hint="هر ویژگی در یک سطر با قالب «کلید: مقدار». گزینه‌های یک ویژگی چندانتخابی را با ویرگول یا نقطه‌ویرگول جدا کنید."
          error={error || undefined}
        >
          {(props) => (
            <Textarea
              {...props}
              rows={4}
              value={text}
              placeholder={'عیار نقره: ۹۲۵\nگیرنده هدیه: مادر، دوست\nنحوه نگهداری: دور از رطوبت'}
              disabled={disabled}
              onChange={(event) => {
                setText(event.currentTarget.value);
                setSnapshot(null);
                setError('');
                setMessage('');
              }}
            />
          )}
        </FormField>
        <Button
          ref={previewButton}
          type="button"
          variant="outline"
          size="sm"
          disabled={disabled || !text.trim()}
          onClick={review}
        >
          پیش‌نمایش تغییرات ویژگی‌ها
        </Button>
        {message ? (
          <p role="status" className="text-sm">
            {message}
          </p>
        ) : null}
        {snapshot ? (
          <section aria-labelledby={titleId} className="space-y-3">
            <h4 id={titleId} className="text-sm font-bold" aria-live="polite">
              پیش‌نمایش {formatAdminInteger(snapshot.rows.length)} سطر
            </h4>
            {optionalTextLines.length ? (
              <div className="space-y-2">
                <Checkbox
                  label="انتخاب همهٔ مشخصات متنی"
                  description="ویژگی‌های بدون فیلد ساختاریافته به ردیف‌های قابل ویرایش کلید و مقدار اضافه می‌شوند."
                  checked={optionalTextLines.every((line) => selected.includes(line))}
                  disabled={disabled}
                  onChange={(event) => {
                    const checked = event.currentTarget.checked;
                    setSelected((current) =>
                      checked
                        ? [...new Set([...current, ...optionalTextLines])]
                        : current.filter((line) => !optionalTextLines.includes(line)),
                    );
                  }}
                />
              </div>
            ) : null}
            <ol className="grid gap-2">
              {snapshot.rows.map((row) => (
                <li
                  key={row.line}
                  className="min-w-0 space-y-1 break-words rounded-[var(--admin-radius-md)] border border-[var(--admin-color-border)] bg-[var(--admin-color-surface)] p-3 text-sm [overflow-wrap:anywhere]"
                >
                  <div className="grid gap-1 sm:grid-cols-2 sm:gap-3">
                    <p className="font-semibold">
                      سطر {formatAdminInteger(row.line)} · <bdi>{row.key || 'بدون کلید'}</bdi> ·{' '}
                      {statusLabels[row.status]}
                    </p>
                    {row.value ? (
                      <p>
                        مقدار <bdi>{row.proposed ?? row.value}</bdi>
                      </p>
                    ) : null}
                  </div>
                  {row.label && row.label !== row.key ? <p>ویژگی فرم «{row.label}»</p> : null}
                  {row.previous !== undefined ? (
                    <p>
                      مقدار فعلی <bdi>{row.previous || 'خالی'}</bdi>
                    </p>
                  ) : null}
                  {row.message ? (
                    <p className="text-xs text-[var(--admin-color-muted)]">{row.message}</p>
                  ) : null}
                  {row.change ? (
                    <Checkbox
                      label={
                        row.status === 'unknown'
                          ? 'ثبت به‌عنوان مشخصات متنی'
                          : row.status === 'replace'
                            ? 'تأیید جایگزینی'
                            : 'افزودن به فرم'
                      }
                      checked={selected.includes(row.line)}
                      disabled={disabled}
                      onChange={(event) =>
                        setSelected((current) =>
                          event.target.checked
                            ? [...current, row.line]
                            : current.filter((line) => line !== row.line),
                        )
                      }
                    />
                  ) : null}
                </li>
              ))}
            </ol>
            {overLimit ? (
              <Alert tone="warning">
                حداکثر {formatAdminInteger(Math.max(0, snapshot.freeTextSlots))} مشخصهٔ متنی دیگر جا
                دارد. تعداد مشخصات متنی تازهٔ انتخاب‌شده را کم کنید.
              </Alert>
            ) : null}
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                size="sm"
                disabled={disabled || !selectedRows.length || overLimit}
                onClick={apply}
              >
                اعمال موارد انتخاب‌شده به فرم ({formatAdminInteger(selectedRows.length)})
              </Button>
              <Button type="button" variant="ghost" size="sm" onClick={() => setSnapshot(null)}>
                بستن پیش‌نمایش
              </Button>
            </div>
          </section>
        ) : null}
      </div>
    </details>
  );
}
