import type { components } from '@hamidian/contracts';
import {
  attributeValueText,
  isGiftAttribute,
  normalizeAttributeAlias,
  type AttributeDefinition,
} from './catalog-attribute-model';
import type { ProductGiftField } from './product-gift-options';
import { giftCodesForSave, giftValueCodes } from './product-gift-options';

export type ProductFormTemplate = components['schemas']['ProductFormTemplateDto'];
export type ProductFormTemplatePage = components['schemas']['ProductFormTemplatePageDto'];

type Category = Readonly<{ id: string; name: string; parentId: string | null; sortOrder?: number }>;

export function parseProductTemplateChoice(value: unknown): string | undefined {
  if (value === 'raw') return value;
  return typeof value === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu.test(value)
    ? value.toLowerCase()
    : undefined;
}

export function selectProductTemplate(
  templates: readonly ProductFormTemplate[],
  selection: string,
  memberships: readonly string[],
  primary: string,
  categories: ReadonlyMap<string, Category>,
) {
  if (selection === 'raw') return undefined;
  if (selection !== 'auto') {
    const picked = templates.find(({ id }) => id === selection);
    if (picked && (!picked.categoryId || memberships.includes(picked.categoryId))) return picked;
  }
  if (memberships.includes(primary) && categories.has(primary)) {
    return templates.find((item) => item.categoryId === primary && item.isDefault);
  }
  if (memberships.length === 0) {
    return templates.find((item) => !item.categoryId && item.isDefault);
  }
  const depth = (id: string) => {
    let node = categories.get(id);
    const visited = new Set([id]);
    while (node?.parentId && !visited.has(node.parentId) && categories.has(node.parentId)) {
      visited.add(node.parentId);
      node = categories.get(node.parentId);
    }
    return visited.size;
  };
  const compare = (left: Category, right: Category) =>
    depth(right.id) - depth(left.id) ||
    (left.sortOrder ?? 0) - (right.sortOrder ?? 0) ||
    left.name.localeCompare(right.name, 'fa');
  const candidates = memberships
    .map((id) => categories.get(id))
    .filter((category) => category !== undefined)
    .sort(compare);
  const [first, second] = candidates;
  if (!first || (second && compare(first, second) === 0)) return undefined;
  return templates.find((item) => item.categoryId === first.id && item.isDefault);
}

export function canSetTemplateAttributeDefault(definition: AttributeDefinition) {
  return (
    definition.source === 'MANUAL' &&
    !['GRAM', 'PER_MILLE'].includes(definition.unit) &&
    !['origin', 'origin-country', 'country-of-origin'].includes(definition.code)
  );
}

export function productTemplateDefaults(
  template: ProductFormTemplate | undefined,
  applicable: readonly AttributeDefinition[],
  fields: readonly ProductGiftField[],
  legacy: readonly { key: string; value: string }[],
) {
  const typed: Record<string, { text: string }> = {};
  const gift: Record<string, readonly string[]> = {};
  const legacyKeys = new Set(
    legacy.filter(({ value }) => value.trim()).map(({ key }) => normalizeAttributeAlias(key)),
  );
  const byCode = new Map(applicable.map((definition) => [definition.code, definition]));
  const giftByCode = new Map(fields.map((field) => [field.definition.code, field]));
  for (const { code, definitionVersion, defaultValue } of template?.attributes ?? []) {
    const definition = byCode.get(code);
    if (
      !defaultValue ||
      !definition ||
      definition.version !== definitionVersion ||
      !canSetTemplateAttributeDefault(definition) ||
      [code, ...(definition.legacyTextKeys ?? [])].some((key) => legacyKeys.has(key))
    )
      continue;
    const giftField = giftByCode.get(code);
    if (giftField) {
      const codes = giftValueCodes(defaultValue);
      const allowed = giftCodesForSave(giftField, codes, []);
      if (allowed.length && allowed.length === codes.length) gift[code] = allowed;
    } else if (!isGiftAttribute(code)) {
      typed[code] = { text: attributeValueText(defaultValue) };
    }
  }
  return { typed, gift };
}

export function orderProductTemplateDefinitions(
  definitions: readonly AttributeDefinition[],
  template: ProductFormTemplate | undefined,
) {
  const ordered = template?.attributes.map(({ code }) => code) ?? [];
  const position = new Map(ordered.map((code, index) => [code, index]));
  return definitions
    .map((definition) => ({
      ...definition,
      showInProductForm:
        position.has(definition.code) ||
        (!definition.categoryIds.length && definition.showInProductForm !== false),
    }))
    .sort(
      (left, right) =>
        (position.get(left.code) ?? Number.MAX_SAFE_INTEGER) -
        (position.get(right.code) ?? Number.MAX_SAFE_INTEGER),
    );
}
