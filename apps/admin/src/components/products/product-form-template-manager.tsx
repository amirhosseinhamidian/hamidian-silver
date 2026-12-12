'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { ProductAttributeFields } from '@/components/catalog-attributes/product-attribute-fields';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button, ButtonLink } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/form-control';
import { Select } from '@/components/ui/select';
import {
  attributeValueFromText,
  attributeValueText,
  isGiftAttribute,
  productAttributeApplies,
  type AttributeDefinition,
} from '@/lib/catalog/catalog-attribute-model';
import type { ProductFormData } from '@/lib/catalog/catalog-data';
import {
  canSetTemplateAttributeDefault,
  type ProductFormTemplate,
  type ProductFormTemplatePage,
} from '@/lib/catalog/product-form-templates';
import { productGiftFields, type ProductGiftOptions } from '@/lib/catalog/product-gift-options';
import { PRODUCT_PLATING_OPTIONS } from '@/lib/catalog/product-paste-preview';
import { formatAdminInteger } from '@/lib/presentation/formatters';

type Lookups = Pick<ProductFormData, 'categories' | 'sizeGroups'> & {
  definitions: readonly AttributeDefinition[];
  giftOptions: ProductGiftOptions | null;
};

function ProductFormTemplateEditor({
  template,
  categories,
  sizeGroups,
  definitions,
  giftOptions,
  onClose,
}: Lookups & { template: ProductFormTemplate | null; onClose: () => void }) {
  const router = useRouter();
  const [title, setTitle] = useState(template?.title ?? '');
  const [category, setCategory] = useState(template?.categoryId ?? 'general');
  const [size, setSize] = useState(template?.sizeGroupId ?? 'none');
  const [plating, setPlating] = useState<string>(template?.defaultPlatingType ?? 'none');
  const [active, setActive] = useState(template?.isActive ?? true);
  const [defaultTemplate, setDefaultTemplate] = useState(template?.isDefault ?? false);
  const [attributes, setAttributes] = useState(() =>
    (template?.attributes ?? []).map((item) => ({
      ...item,
      text: attributeValueText(item.defaultValue ?? null),
    })),
  );
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const categoryMap = new Map(
    categories.filter(({ active }) => active).map((item) => [item.id, item]),
  );
  const members = category === 'general' ? [] : [category];
  const applicable = definitions.filter((definition) =>
    productAttributeApplies(definition, members, categoryMap),
  );
  const available = applicable.filter(
    ({ code }) => !attributes.some((attribute) => attribute.code === code),
  );
  const gifts = new Map(
    productGiftFields(giftOptions, applicable, members, categoryMap).map((field) => [
      field.definition.code,
      field.choices,
    ]),
  );

  function move(index: number, position: number) {
    setAttributes((current) => {
      const next = [...current];
      const [moved] = next.splice(index, 1);
      if (!moved) return current;
      next.splice(position, 0, moved);
      return next;
    });
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setError('');
    try {
      const entries = attributes.map(({ code, definitionVersion, defaultValue, text }) => {
        const definition = applicable.find((item) => item.code === code);
        if (
          !active &&
          template?.attributes.some(
            (item) => item.code === code && text === attributeValueText(item.defaultValue ?? null),
          )
        )
          return { code, definitionVersion, defaultValue };
        if (!definition) {
          throw new Error(
            `ویژگی «${definitions.find((item) => item.code === code)?.label ?? code}» را از قالب این دسته بردارید.`,
          );
        }
        try {
          return {
            code,
            definitionVersion: definition.version,
            ...(text.trim() ? { defaultValue: attributeValueFromText(text, definition) } : {}),
          };
        } catch (caught) {
          throw new Error(
            `«${definition.label}» — ${caught instanceof Error ? caught.message : 'مقدار معتبر نیست.'}`,
          );
        }
      });
      const endpoint = '/api/catalog/product-form-templates';
      const response = await fetch(template ? `${endpoint}/${template.id}` : endpoint, {
        method: template ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: title.trim(),
          categoryId: category === 'general' ? null : category,
          sizeGroupId: size === 'none' ? null : size,
          defaultPlatingType: plating === 'none' ? null : plating,
          isActive: active,
          isDefault: defaultTemplate,
          attributes: entries,
          ...(template ? { expectedRevision: template.revision } : {}),
        }),
      });
      if (!response.ok) {
        const data = await response.json().catch(() => null);
        if (response.status === 409) {
          throw new Error(
            'قالب یا رجیستری تغییر کرده است. پس از تازه‌کردن صفحه، نسخهٔ تازه را بازبینی کنید.',
          );
        }
        throw new Error(data?.error?.message ?? data?.message ?? 'ذخیرهٔ قالب انجام نشد.');
      }
      onClose();
      router.refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'ذخیرهٔ قالب انجام نشد.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card title={template ? `ویرایش «${template.title}»` : 'قالب جدید'}>
      <form className="space-y-4" onSubmit={(event) => void save(event)}>
        {error ? <Alert tone="danger">{error}</Alert> : null}
        <div className="grid gap-4 md:grid-cols-2">
          <FormField id="template-title" label="عنوان قالب" required>
            {(props) => (
              <Input
                {...props}
                required
                maxLength={100}
                value={title}
                onChange={(event) => setTitle(event.currentTarget.value)}
                disabled={saving}
              />
            )}
          </FormField>
          <FormField id="template-category" label="دستهٔ قالب">
            {(props) => (
              <Select
                {...props}
                value={category}
                onValueChange={setCategory}
                disabled={saving}
                options={[
                  { value: 'general', label: 'عمومی' },
                  ...categories
                    .filter((item) => item.active || item.id === category)
                    .map((item) => ({ value: item.id, label: item.name, disabled: !item.active })),
                ]}
              />
            )}
          </FormField>
          <FormField id="template-size" label="گروه سایز پیش‌فرض">
            {(props) => (
              <Select
                {...props}
                value={size}
                onValueChange={setSize}
                disabled={saving}
                options={[
                  { value: 'none', label: 'بدون گروه سایز' },
                  ...sizeGroups
                    .filter((item) => item.active || item.id === size)
                    .map((item) => ({ value: item.id, label: item.name, disabled: !item.active })),
                ]}
              />
            )}
          </FormField>
          <FormField id="template-plating" label="آبکاری پیش‌فرض">
            {(props) => (
              <Select
                {...props}
                value={plating}
                onValueChange={setPlating}
                disabled={saving}
                options={PRODUCT_PLATING_OPTIONS}
              />
            )}
          </FormField>
        </div>
        <div className="flex flex-wrap gap-4">
          <Checkbox
            id="template-active"
            label="فعال"
            checked={active}
            disabled={saving}
            onChange={(event) => {
              const checked = event.currentTarget.checked;
              setActive(checked);
              if (!checked) setDefaultTemplate(false);
            }}
          />
          <Checkbox
            id="template-default"
            label="پیش‌فرض این دسته یا دامنهٔ عمومی"
            checked={defaultTemplate}
            disabled={saving || !active}
            onChange={(event) => setDefaultTemplate(event.currentTarget.checked)}
          />
        </div>
        <FormField id="template-add-attribute" label="افزودن ویژگی به قالب">
          {(props) => (
            <Select
              {...props}
              value=""
              disabled={saving || !available.length}
              options={[
                { label: 'انتخاب ویژگی', value: '' },
                ...available.map((item) => ({ label: item.label, value: item.code })),
              ]}
              onValueChange={(code) => {
                const definition = available.find((item) => item.code === code);
                if (definition)
                  setAttributes((current) => [
                    ...current,
                    {
                      code,
                      definitionVersion: definition.version,
                      text: '',
                    },
                  ]);
              }}
            />
          )}
        </FormField>
        {attributes.length ? (
          <ol className="space-y-3" aria-label="ترتیب ویژگی‌های قالب">
            {attributes.map(({ code, text, definitionVersion }, index) => {
              const definition = applicable.find((item) => item.code === code);
              const label = definitions.find((item) => item.code === code)?.label ?? code;
              return (
                <li
                  key={code}
                  className="space-y-2 rounded-[var(--admin-radius-md)] border border-[var(--admin-color-border)] p-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <strong className="text-sm">
                      {formatAdminInteger(index + 1)}. {label}
                    </strong>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        aria-label={`بالابردن ${label}`}
                        disabled={saving || index === 0}
                        onClick={() => move(index, index - 1)}
                      >
                        بالا
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        aria-label={`پایین‌بردن ${label}`}
                        disabled={saving || index === attributes.length - 1}
                        onClick={() => move(index, index + 1)}
                      >
                        پایین
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        aria-label={`حذف ${label} از قالب`}
                        disabled={saving}
                        onClick={() =>
                          setAttributes((current) => current.filter((item) => item.code !== code))
                        }
                      >
                        حذف
                      </Button>
                    </div>
                  </div>
                  {!definition ? (
                    <p className="text-sm">این ویژگی در دستهٔ انتخاب‌شده قابل استفاده نیست.</p>
                  ) : canSetTemplateAttributeDefault(definition) ? (
                    <>
                      <p className="text-xs text-[var(--admin-color-muted)]">مقدار ثابت اختیاری</p>
                      {definition.version !== definitionVersion ? (
                        <Alert tone="warning">
                          تعریف به‌روز شده است. مقدار ثابت را بازبینی کنید.
                        </Alert>
                      ) : null}
                      <ProductAttributeFields
                        definitions={[
                          {
                            ...definition,
                            isRequired: false,
                            showInProductForm: true,
                            options: isGiftAttribute(code)
                              ? [...(gifts.get(code) ?? [])]
                              : definition.options,
                          },
                        ]}
                        stored={new Map()}
                        inputs={{ [code]: { text } }}
                        legacy={[]}
                        errors={{}}
                        disabled={saving}
                        onChange={(_, input) =>
                          setAttributes((current) =>
                            current.map((item) =>
                              item.code === code ? { ...item, text: input.text } : item,
                            ),
                          )
                        }
                      />
                    </>
                  ) : (
                    <p className="text-sm text-[var(--admin-color-muted)]">
                      مقدار هنگام ثبت هر محصول وارد می‌شود.
                    </p>
                  )}
                </li>
              );
            })}
          </ol>
        ) : null}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" loading={saving}>
            ذخیرهٔ قالب
          </Button>
          <Button type="button" variant="outline" onClick={onClose} disabled={saving}>
            لغو
          </Button>
        </div>
      </form>
    </Card>
  );
}

export function ProductFormTemplateManager({
  page,
  canWrite,
  failed,
  ...lookups
}: Lookups & { page: ProductFormTemplatePage | null; canWrite: boolean; failed: boolean }) {
  const [editing, setEditing] = useState<ProductFormTemplate | null | undefined>();
  const categoryById = new Map(lookups.categories.map((category) => [category.id, category]));
  return (
    <div className="space-y-4">
      {failed ? (
        <Alert tone="danger">اطلاعات قالب یا رجیستری دریافت نشد. صفحه را تازه کنید.</Alert>
      ) : null}
      {canWrite && !failed && editing === undefined ? (
        <Button type="button" onClick={() => setEditing(null)}>
          ساخت قالب
        </Button>
      ) : null}
      {editing !== undefined ? (
        <ProductFormTemplateEditor
          key={editing?.id ?? 'new'}
          template={editing}
          {...lookups}
          onClose={() => setEditing(undefined)}
        />
      ) : null}
      {page?.items.length ? (
        <ul className="grid gap-3 md:grid-cols-2" aria-label="قالب‌های ثبت محصول">
          {page.items.map((template) => (
            <li key={template.id}>
              <Card
                title={template.title}
                description={
                  template.categoryId
                    ? (categoryById.get(template.categoryId)?.name ?? 'دستهٔ خارج از دسترس')
                    : 'عمومی'
                }
              >
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone={template.isActive ? 'success' : 'neutral'}>
                    {template.isActive ? 'فعال' : 'غیرفعال'}
                  </Badge>
                  {template.isDefault ? <Badge tone="info">پیش‌فرض</Badge> : null}
                  {canWrite && !failed ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={editing !== undefined}
                      aria-label={`ویرایش ${template.title}`}
                      onClick={() => setEditing(template)}
                    >
                      ویرایش
                    </Button>
                  ) : null}
                </div>
              </Card>
            </li>
          ))}
        </ul>
      ) : page ? (
        <Alert tone="info">در این صفحه قالبی وجود ندارد.</Alert>
      ) : null}
      {page && (page.page > 1 || page.page * page.limit < page.total) ? (
        <nav className="flex flex-wrap gap-2" aria-label="صفحه‌بندی قالب‌ها">
          {page.page > 1 ? (
            <ButtonLink variant="outline" href={`?page=${page.page - 1}`}>
              صفحهٔ قبلی
            </ButtonLink>
          ) : null}
          {page.page * page.limit < page.total ? (
            <ButtonLink variant="outline" href={`?page=${page.page + 1}`}>
              صفحهٔ بعد
            </ButtonLink>
          ) : null}
        </nav>
      ) : null}
    </div>
  );
}
