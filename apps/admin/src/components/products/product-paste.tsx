'use client';

import { useId, useRef, useState } from 'react';

import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Textarea } from '@/components/ui/form-control';
import { FormField } from '@/components/ui/form-field';
import type { ProductPastePlan } from '@/lib/catalog/product-paste-preview';
import {
  PRODUCT_PASTE_AI_PROMPT,
  PRODUCT_PASTE_EXAMPLE,
} from '@/lib/catalog/product-paste-template';
import { formatAdminInteger } from '@/lib/presentation/formatters';

const statuses: Record<ProductPastePlan['rows'][number]['status'], string> = {
  add: 'افزودن',
  replace: 'جایگزینی',
  same: 'بدون تغییر',
  warning: 'نیازمند بازبینی',
  invalid: 'ناسازگار',
};

export function ProductPaste({
  disabled,
  preview,
  onApply,
}: Readonly<{
  disabled: boolean;
  preview: (text: string) => ProductPastePlan;
  onApply: (plan: ProductPastePlan) => void;
}>) {
  const titleId = useId();
  const previewButton = useRef<HTMLButtonElement>(null);
  const example = useRef<HTMLTextAreaElement>(null);
  const prompt = useRef<HTMLTextAreaElement>(null);
  const [text, setText] = useState('');
  const [plan, setPlan] = useState<ProductPastePlan | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [selectedText, setSelectedText] = useState<readonly number[]>([]);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [copyMessage, setCopyMessage] = useState('');
  const changes = plan?.rows.filter(({ status }) => status === 'add' || status === 'replace') ?? [];
  const needsConfirmation = changes.some(({ status }) => status === 'replace');
  const textChanges = plan?.optionalText.filter(({ line }) => selectedText.includes(line)) ?? [];
  const changeCount = changes.length + textChanges.length;
  const overflow = textChanges.length > Math.max(0, plan?.freeTextSlots ?? 0);

  async function copy(text: string, field: HTMLTextAreaElement | null, label: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopyMessage(`${label} کپی شد.`);
    } catch {
      field?.focus();
      field?.select();
      setCopyMessage(`متن ${label} انتخاب شد. برای کپی از Ctrl+C یا Command+C استفاده کنید.`);
    }
  }

  function review() {
    setError('');
    setMessage('');
    setConfirmed(false);
    setSelectedText([]);
    setPlan(preview(text));
  }

  function apply() {
    if (!plan || !changeCount || overflow || (needsConfirmation && !confirmed)) return;
    if (JSON.stringify(plan) !== JSON.stringify(preview(text))) {
      setPlan(null);
      setConfirmed(false);
      setError('داده‌های فرم یا تعریف‌ها تغییر کرده‌اند. دوباره پیش‌نمایش بگیرید.');
    } else {
      onApply({ ...plan, attributes: [...plan.attributes, ...textChanges] });
      setPlan(null);
      setMessage(`${formatAdminInteger(changeCount)} تغییر در فرم اعمال شد.`);
    }
    previewButton.current?.focus();
  }

  return (
    <details className="space-y-4 rounded-[var(--admin-radius-lg)] border border-[var(--admin-color-border)] bg-[var(--admin-color-surface)] p-4">
      <summary className="cursor-pointer font-bold">ورود یکجای اطلاعات محصول</summary>
      <details className="space-y-2">
        <summary className="cursor-pointer text-sm font-semibold">
          نمونهٔ قابل کپی قالب PF/1
        </summary>
        <Textarea
          ref={example}
          aria-label="نمونهٔ قالب PF/1"
          readOnly
          rows={7}
          value={PRODUCT_PASTE_EXAMPLE}
        />
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => void copy(PRODUCT_PASTE_EXAMPLE, example.current, 'نمونه')}
        >
          کپی نمونه
        </Button>
      </details>
      <details className="space-y-2">
        <summary className="cursor-pointer text-sm font-semibold">پرامپت آمادهٔ هوش مصنوعی</summary>
        <Textarea
          ref={prompt}
          aria-label="پرامپت قالب PF/1 برای هوش مصنوعی"
          readOnly
          rows={7}
          value={PRODUCT_PASTE_AI_PROMPT}
        />
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => void copy(PRODUCT_PASTE_AI_PROMPT, prompt.current, 'پرامپت')}
        >
          کپی پرامپت
        </Button>
      </details>
      {copyMessage ? (
        <p role="status" className="text-sm">
          {copyMessage}
        </p>
      ) : null}
      <FormField
        id="product-full-paste"
        label="متن کامل محصول"
        hint="متن را با سطر PF/1 وارد کنید. پس از اعمال در فرم، محصول را با دکمهٔ ذخیره ثبت کنید."
        error={error || undefined}
      >
        {(props) => (
          <Textarea
            {...props}
            rows={7}
            value={text}
            disabled={disabled}
            onChange={(event) => {
              setText(event.currentTarget.value);
              setPlan(null);
              setError('');
              setMessage('');
            }}
          />
        )}
      </FormField>
      <Button
        ref={previewButton}
        type="button"
        size="sm"
        variant="outline"
        disabled={disabled || !text.trim()}
        onClick={review}
      >
        پیش‌نمایش اطلاعات محصول
      </Button>
      {message ? (
        <p role="status" className="text-sm">
          {message}
        </p>
      ) : null}
      {plan ? (
        <section aria-labelledby={titleId} className="space-y-3">
          <h2 id={titleId} aria-live="polite" className="font-bold">
            پیش‌نمایش ورود یکجا · {formatAdminInteger(changeCount)} تغییر
          </h2>
          {plan.optionalText.length > 0 ? (
            <Checkbox
              label="انتخاب همهٔ مشخصات متنی"
              description="برای افزودن مشخصاتی که فیلد ساختاریافته ندارند."
              checked={plan.optionalText.every(({ line }) => selectedText.includes(line))}
              disabled={disabled}
              onChange={(event) =>
                setSelectedText(
                  event.currentTarget.checked ? plan.optionalText.map(({ line }) => line) : [],
                )
              }
            />
          ) : null}
          {plan.rows.length ? (
            <ol className="grid gap-2 sm:grid-cols-2">
              {plan.rows.map((row, index) => (
                <li
                  key={`${row.line}-${index}`}
                  className="min-w-0 space-y-1 rounded-[var(--admin-radius-md)] border border-[var(--admin-color-border)] p-3 text-sm [overflow-wrap:anywhere]"
                >
                  <p className="font-semibold">
                    سطر {formatAdminInteger(row.line)} · <bdi>{row.label}</bdi> ·{' '}
                    {statuses[row.status]}
                  </p>
                  {row.previous !== undefined ? (
                    <p className="whitespace-pre-wrap">
                      مقدار فعلی <bdi>{row.previous || 'خالی'}</bdi>
                    </p>
                  ) : null}
                  {row.proposed ? (
                    <p className="whitespace-pre-wrap">
                      مقدار پیشنهادی <bdi>{row.proposed}</bdi>
                    </p>
                  ) : null}
                  {row.message ? (
                    <p className="text-xs text-[var(--admin-color-muted)]">{row.message}</p>
                  ) : null}
                  {plan.optionalText.some(({ line }) => line === row.line) ? (
                    <Checkbox
                      label="ثبت به‌عنوان مشخصات متنی"
                      checked={selectedText.includes(row.line)}
                      disabled={disabled}
                      onChange={(event) => {
                        const checked = event.currentTarget.checked;
                        setSelectedText((current) =>
                          checked
                            ? [...current, row.line]
                            : current.filter((line) => line !== row.line),
                        );
                      }}
                    />
                  ) : null}
                </li>
              ))}
            </ol>
          ) : (
            <Alert tone="info">این متن فیلدی برای اعمال ندارد.</Alert>
          )}
          {needsConfirmation ? (
            <Checkbox
              label="جایگزینی مقادیر فعلی را طبق پیش‌نمایش تأیید می‌کنم"
              checked={confirmed}
              disabled={disabled}
              onChange={(event) => setConfirmed(event.currentTarget.checked)}
            />
          ) : null}
          {overflow ? (
            <Alert tone="warning">
              حداکثر {formatAdminInteger(Math.max(0, plan.freeTextSlots))} مشخصهٔ متنی دیگر جا دارد.
            </Alert>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              size="sm"
              disabled={disabled || !changeCount || overflow || (needsConfirmation && !confirmed)}
              onClick={apply}
            >
              اعمال اطلاعات به فرم
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => {
                setPlan(null);
                previewButton.current?.focus();
              }}
            >
              بستن پیش‌نمایش ورود یکجا
            </Button>
          </div>
        </section>
      ) : null}
    </details>
  );
}
