'use client';

import { useId, useRef, useState } from 'react';
import { AdminIcon } from '@/components/layout/admin-icon';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { formatAdminInteger } from '@/lib/presentation/formatters';
import { AttachmentGallery } from './attachment-gallery';
import { attachmentFormats, type AttachmentFormat } from './attachment-types';

type Props = {
  label: string;
  formats: readonly AttachmentFormat[];
  maxFiles: number;
  maxBytes: number;
  files: readonly File[];
  onFilesChange: (files: File[]) => void;
  required?: boolean;
  disabled?: boolean;
  loading?: boolean;
  error?: string;
};

export function AttachmentFilePicker({
  label,
  formats,
  maxFiles,
  maxBytes,
  files,
  onFilesChange,
  required,
  disabled,
  loading,
  error,
}: Props) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const choose = useRef<HTMLButtonElement>(null);
  const replace = useRef<number | null>(null);
  const [message, setMessage] = useState('');
  const locked = Boolean(disabled || loading);
  const formatHint = formats.map((format) => attachmentFormats[format]).join('، ');
  const capacityHint = maxFiles > 1 ? `حداکثر ${formatAdminInteger(maxFiles)} فایل، ` : '';
  const sizeHint = `هر فایل تا ${formatAdminInteger(maxBytes / (1024 * 1024))} مگابایت`;

  function openPicker(index: number | null) {
    const control = input.current;
    if (locked || !control) return;
    replace.current = index;
    control.multiple = index === null && maxFiles > 1;
    control.click();
  }

  function applySelection(selected: File[]) {
    const index = replace.current;
    replace.current = null;
    if (locked || !selected.length) return;
    const next =
      index === null
        ? [...files, ...selected]
        : files.flatMap((file, i) => (i === index ? selected : [file]));
    if (next.length > maxFiles) {
      setMessage(`حداکثر ${formatAdminInteger(maxFiles)} فایل می‌توانید انتخاب کنید.`);
    } else if (
      selected.some((file) => !file.size || !formats.some((format) => format === file.type))
    ) {
      setMessage(`فایل معتبر با فرمت ${formatHint} انتخاب کنید.`);
    } else if (selected.some((file) => file.size > maxBytes)) {
      setMessage(`حجم نامعتبر است. ${sizeHint}.`);
    } else {
      setMessage('');
      onFilesChange(next);
    }
  }

  return (
    <div
      role="group"
      aria-labelledby={id + '-label'}
      aria-busy={loading || undefined}
      className="min-w-0 space-y-2"
    >
      <p id={id + '-label'} className="text-sm font-semibold">
        {label} {required && <span className="text-xs">(الزامی)</span>}
      </p>
      <input
        hidden
        type="file"
        ref={input}
        aria-label={label}
        aria-describedby={id + '-help'}
        accept={formats.join(',')}
        disabled={locked}
        onChange={(event) => {
          const selected = Array.from(event.currentTarget.files ?? []);
          event.currentTarget.value = '';
          applySelection(selected);
        }}
      />
      <Button
        ref={choose}
        variant="outline"
        size="sm"
        leadingIcon={<AdminIcon name="clipboard" className="size-4" />}
        loading={loading}
        disabled={locked || files.length >= maxFiles}
        onClick={() => openPicker(null)}
      >
        {loading ? 'در حال ارسال فایل‌ها…' : 'انتخاب فایل'}
      </Button>
      <p id={id + '-help'} className="text-xs text-[var(--admin-color-muted)]">
        {formatHint} · {capacityHint}
        {sizeHint}
      </p>
      <AttachmentGallery
        scopeKey={id}
        disabled={locked}
        groups={[
          {
            id,
            items: files.map((file, index) => ({
              source: 'draft',
              id: `${file.name}:${file.lastModified}:${index}`,
              title: file.name,
              file,
              onReplace: () => openPicker(index),
              onRemove: () => {
                setMessage('');
                onFilesChange(files.filter((_, i) => i !== index));
                requestAnimationFrame(() => choose.current?.focus());
              },
            })),
          },
        ]}
      />
      {(error || message) && <Alert tone="danger">{message || error}</Alert>}
    </div>
  );
}
