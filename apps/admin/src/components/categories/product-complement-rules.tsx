'use client';

import type { components } from '@hamidian/contracts';
import { useState, type FormEvent } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/form-control';
import { Select } from '@/components/ui/select';
import {
  productAttributeApplies,
  type AttributeDefinition,
} from '@/lib/catalog/catalog-attribute-model';
import type { AdminCategory } from '@/lib/catalog/catalog-model';

type Rule = components['schemas']['ProductComplementRuleDto'];
type RuleInput = components['schemas']['ProductComplementRuleInputDto'];
const noCondition = '_none';
const emptyRule: RuleInput = {
  sourceCategoryId: '',
  targetCategoryId: '',
  priority: 0,
  isActive: true,
  requireKnownFit: false,
};

export function ProductComplementRules({
  categories,
  definitions,
  initialRules,
  canWrite,
}: {
  categories: readonly AdminCategory[];
  definitions: readonly AttributeDefinition[];
  initialRules: readonly Rule[];
  canWrite: boolean;
}) {
  const [rules, setRules] = useState(initialRules);
  const [id, setId] = useState<string>();
  const [input, setInput] = useState<RuleInput>(emptyRule);
  const [status, setStatus] = useState<{ ok: boolean; message: string }>();
  const [saving, setSaving] = useState(false);
  const active = categories.filter(({ active }) => active);
  const activeById = new Map(active.map((category) => [category.id, category]));
  const options = (selected: string) =>
    categories
      .filter(({ active, id }) => active || id === selected)
      .map(({ id, name }) => ({ value: id, label: name }));

  function attributeOptions(
    categoryId: string,
    kind: 'NUMBER' | 'BOOLEAN',
    selected?: string | null,
  ) {
    return [
      { value: noCondition, label: 'بدون شرط' },
      ...definitions
        .filter(
          (definition) =>
            definition.code === selected ||
            (definition.source === 'MANUAL' &&
              definition.kind === kind &&
              definition.unit === (kind === 'NUMBER' ? 'MILLIMETER' : 'NONE') &&
              productAttributeApplies(definition, [categoryId], activeById)),
        )
        .map(({ code, label }) => ({ value: code, label })),
      ...(selected && !definitions.some(({ code }) => code === selected)
        ? [{ value: selected, label: `ویژگی در دسترس نیست (${selected})` }]
        : []),
    ];
  }

  function edit(rule?: Rule) {
    setId(rule?.id);
    setInput(rule ?? emptyRule);
    setStatus(undefined);
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving || !canWrite || !input.sourceCategoryId || !input.targetCategoryId) return;
    setSaving(true);
    setStatus(undefined);
    const ruleId = id ?? crypto.randomUUID();
    setId(ruleId);
    try {
      const body: RuleInput = {
        sourceCategoryId: input.sourceCategoryId,
        targetCategoryId: input.targetCategoryId,
        priority: input.priority,
        isActive: input.isActive,
        requireKnownFit: input.requireKnownFit,
        sourceAbsentAttributeCode: input.sourceAbsentAttributeCode ?? null,
        sourceOpeningAttributeCode: input.sourceOpeningAttributeCode ?? null,
        targetWidthAttributeCode: input.targetWidthAttributeCode ?? null,
      };
      const response = await fetch(`/api/catalog/complement-rules/${ruleId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result?.error?.message ?? 'ذخیرهٔ قاعده انجام نشد.');
      const saved = result as Rule;
      setRules((current) =>
        [...current.filter((rule) => rule.id !== saved.id), saved].sort(
          (left, right) => left.priority - right.priority || left.id.localeCompare(right.id),
        ),
      );
      setStatus({ ok: true, message: 'قاعده ذخیره شد.' });
    } catch (error) {
      setStatus({
        ok: false,
        message: error instanceof Error ? error.message : 'ذخیرهٔ قاعده انجام نشد.',
      });
    } finally {
      setSaving(false);
    }
  }

  const categoryName = (id: string) =>
    categories.find((category) => category.id === id)?.name ?? 'دستهٔ در دسترس‌نبوده';
  const evidenceFields = [
    {
      key: 'sourceAbsentAttributeCode',
      label: 'ویژگی مبدأ که باید مقدار «خیر» داشته باشد',
      kind: 'BOOLEAN',
      category: input.sourceCategoryId,
    },
    {
      key: 'sourceOpeningAttributeCode',
      label: 'اندازهٔ دهانهٔ مبدأ به میلی‌متر',
      kind: 'NUMBER',
      category: input.sourceCategoryId,
    },
    {
      key: 'targetWidthAttributeCode',
      label: 'پهنای مکمل به میلی‌متر',
      kind: 'NUMBER',
      category: input.targetCategoryId,
    },
  ] as const;

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card title="قواعد ثبت‌شده">
        {rules.length ? (
          <ul className="space-y-2">
            {rules.map((rule) => (
              <li
                key={rule.id}
                className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--admin-color-border)] py-2 text-sm"
              >
                <div>
                  <p>
                    از {categoryName(rule.sourceCategoryId)} به{' '}
                    {categoryName(rule.targetCategoryId)}
                  </p>
                  <p className="text-xs text-[var(--admin-color-muted)]">
                    {rule.isActive ? 'فعال' : 'غیرفعال'} · اولویت{' '}
                    {rule.priority.toLocaleString('fa-IR')}
                  </p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={saving}
                  onClick={() => edit(rule)}
                >
                  {canWrite ? 'ویرایش قاعده' : 'مشاهدهٔ قاعده'}
                </Button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm">قاعده‌ای ثبت نشده است.</p>
        )}
      </Card>
      <Card
        title={id ? 'جزئیات قاعده' : 'قاعدهٔ تازه'}
        action={
          canWrite ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={saving}
              onClick={() => edit()}
            >
              قاعدهٔ تازه
            </Button>
          ) : undefined
        }
      >
        <form onSubmit={save} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <FormField id="complement-rule-source" label="دستهٔ مبدأ" required>
              {(props) => (
                <Select
                  {...props}
                  value={input.sourceCategoryId}
                  disabled={!canWrite || saving}
                  options={options(input.sourceCategoryId)}
                  onValueChange={(sourceCategoryId) =>
                    setInput({
                      ...input,
                      sourceCategoryId,
                      sourceAbsentAttributeCode: null,
                      sourceOpeningAttributeCode: null,
                    })
                  }
                />
              )}
            </FormField>
            <FormField id="complement-rule-target" label="دستهٔ مکمل" required>
              {(props) => (
                <Select
                  {...props}
                  value={input.targetCategoryId}
                  disabled={!canWrite || saving}
                  options={options(input.targetCategoryId)}
                  onValueChange={(targetCategoryId) =>
                    setInput({ ...input, targetCategoryId, targetWidthAttributeCode: null })
                  }
                />
              )}
            </FormField>
          </div>
          <FormField
            id="complement-rule-priority"
            label="اولویت"
            hint="عدد کمتر زودتر بررسی می‌شود."
          >
            {(props) => (
              <Input
                {...props}
                type="number"
                min={0}
                max={10_000}
                value={input.priority}
                disabled={!canWrite || saving}
                onChange={(event) => setInput({ ...input, priority: Number(event.target.value) })}
              />
            )}
          </FormField>
          {evidenceFields.map(({ key, label, kind, category }) => (
            <FormField key={key} id={`complement-rule-${key}`} label={label}>
              {(props) => (
                <Select
                  {...props}
                  value={input[key] ?? noCondition}
                  disabled={!canWrite || saving || !category}
                  options={attributeOptions(category, kind, input[key])}
                  onValueChange={(value) =>
                    setInput({ ...input, [key]: value === noCondition ? null : value })
                  }
                />
              )}
            </FormField>
          ))}
          <Checkbox
            id="complement-known-fit"
            label="پیشنهاد فقط با اندازهٔ ثبت‌شدهٔ هر دو کالا"
            checked={input.requireKnownFit}
            disabled={!canWrite || saving}
            onChange={(event) => setInput({ ...input, requireKnownFit: event.target.checked })}
          />
          <Checkbox
            id="complement-rule-active"
            label="قاعده فعال باشد"
            checked={input.isActive}
            disabled={!canWrite || saving}
            onChange={(event) => setInput({ ...input, isActive: event.target.checked })}
          />
          {status ? <Alert tone={status.ok ? 'success' : 'danger'}>{status.message}</Alert> : null}
          {canWrite ? (
            <Button
              type="submit"
              loading={saving}
              disabled={!input.sourceCategoryId || !input.targetCategoryId}
            >
              ذخیرهٔ قاعده
            </Button>
          ) : null}
        </form>
      </Card>
    </div>
  );
}
