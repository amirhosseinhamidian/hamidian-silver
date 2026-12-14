'use client';

import { useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button, ButtonLink } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { FormField } from '@/components/ui/form-field';
import { Select } from '@/components/ui/select';
import type { ProductFormTemplate } from '@/lib/catalog/product-form-templates';

export type TemplateConflict = Readonly<{
  key: string;
  label: string;
  previous: string;
  next: string;
}>;

export type TemplatePreview = Readonly<{
  template: ProductFormTemplate | undefined;
  categoryLabel?: string;
  outside: readonly string[];
  conflicts: readonly TemplateConflict[];
  defaults: readonly string[];
}>;

export function ProductTemplatePreview({
  preview,
  onApply,
  onCancel,
}: {
  preview: TemplatePreview;
  onApply: (replace: ReadonlySet<string>) => void;
  onCancel: () => void;
}) {
  const [replace, setReplace] = useState<ReadonlySet<string>>(() => new Set());
  return (
    <Alert tone="warning" title="بازبینی تغییر قالب یا دسته">
      <div className="space-y-3">
        <p>
          قالب مقصد «{preview.template?.title ?? 'فرم خام'}»
          {preview.categoryLabel ? ` برای «${preview.categoryLabel}»` : ''}.
        </p>
        <p>اطلاعات واردشده با انتخاب «حفظ مقدار فعلی» باقی می‌مانند.</p>
        {preview.defaults.length ? (
          <p>پیش‌فرض فیلدهای دست‌نخورده · {preview.defaults.join('، ')}</p>
        ) : null}
        {preview.outside.length ? (
          <p>
            خارج از دامنهٔ دسته · {preview.outside.join('، ')}. این مقدارها برای بازبینی در فرم
            می‌مانند و در این دسته ذخیره نمی‌شوند.
          </p>
        ) : null}
        {preview.conflicts.map(({ key, label, previous, next }) => (
          <FormField
            key={key}
            id={`template-conflict-${key}`}
            label={label}
            hint={`مقدار فعلی «${previous}» و پیشنهاد قالب «${next}»${key === 'size' ? '. با جایگزینی، انتخاب سایزهای قبلی پاک می‌شود.' : ''}`}
          >
            {(props) => (
              <Select
                {...props}
                value={replace.has(key) ? 'replace' : 'keep'}
                options={[
                  { label: 'حفظ مقدار فعلی', value: 'keep' },
                  { label: 'جایگزینی با پیش‌فرض قالب', value: 'replace' },
                ]}
                onValueChange={(value) =>
                  setReplace((current) => {
                    const next = new Set(current);
                    if (value === 'replace') next.add(key);
                    else next.delete(key);
                    return next;
                  })
                }
              />
            )}
          </FormField>
        ))}
        <div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" onClick={() => onApply(replace)}>
            تأیید تغییر
          </Button>
          <Button type="button" size="sm" variant="outline" onClick={onCancel}>
            لغو تغییر
          </Button>
        </div>
      </div>
    </Alert>
  );
}

export function ProductFormTemplatePicker({
  templates,
  selection,
  active,
  disabled,
  unavailable,
  failed,
  onChoose,
}: {
  templates: readonly ProductFormTemplate[];
  selection: string;
  active: ProductFormTemplate | undefined;
  disabled: boolean;
  unavailable: boolean;
  failed: boolean;
  onChoose: (choice: string) => void;
}) {
  return (
    <Card
      title="قالب ثبت"
      action={
        <ButtonLink href="/catalog-attributes/templates" size="sm" variant="ghost">
          مدیریت قالب‌ها
        </ButtonLink>
      }
    >
      <div className="space-y-3">
        <p className="text-sm" role="status">
          قالب فعلی · {active?.title ?? 'فرم خام'}
        </p>
        {failed ? (
          <Alert tone="warning">قالب‌ها دریافت نشدند. فرم خام قابل استفاده است.</Alert>
        ) : unavailable ? (
          <Alert tone="warning">قالب ثبت قبلی دیگر در دسترس نیست. فرم خام باز شد.</Alert>
        ) : null}
        <FormField id="product-template-choice" label="تغییر قالب">
          {(props) => (
            <Select
              {...props}
              value={selection}
              disabled={disabled}
              options={[
                { label: 'پیش‌فرض دسته', value: 'auto' },
                { label: 'فرم خام', value: 'raw' },
                ...templates.map(({ id, title }) => ({ label: title, value: id })),
              ]}
              onValueChange={onChoose}
            />
          )}
        </FormField>
      </div>
    </Card>
  );
}
