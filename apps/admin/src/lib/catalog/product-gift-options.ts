import type { components } from '@hamidian/contracts';

import type { AttributeDefinition, AttributeValue } from './catalog-attribute-model';

type Settings = components['schemas']['PublicGiftFinderSettingsDto'];
type Group = 'recipient' | 'occasion' | 'style';
type Option = Readonly<
  Pick<components['schemas']['GiftOptionDto'], 'value' | 'label' | 'categoryIds'>
>;
type ProductGiftCategory = { parentId: string | null };

export type ProductGiftOptions = Readonly<{
  enabled: boolean;
  options: Readonly<Record<Group, readonly Option[]>>;
}>;

const fieldCodes = ['gift-recipient', 'gift-occasion', 'gift-style', 'intended-for'] as const;
const groups = {
  'gift-recipient': 'recipient',
  'gift-occasion': 'occasion',
  'gift-style': 'style',
  'intended-for': 'recipient',
} as const;
const currentRecipientPrefix = 'recipient:';

export function parseProductGiftOptions(value: unknown): ProductGiftOptions | null {
  if (!value || typeof value !== 'object') return null;
  const { enabled, options } = value as Partial<Settings>;
  if (typeof enabled !== 'boolean' || !options) return null;
  const { recipient, occasion, style } = options;
  if (![recipient, occasion, style].every(Array.isArray)) return null;
  const pick = ({ value, label, categoryIds }: Option) => ({ value, label, categoryIds });
  return {
    enabled,
    options: {
      recipient: recipient.map(pick),
      occasion: occasion.map(pick),
      style: style.map(pick),
    },
  };
}

export type ProductGiftField = Readonly<{
  definition: AttributeDefinition;
  choices: readonly { code: string; label: string }[];
}>;

export function productGiftFields(
  settings: ProductGiftOptions | null | undefined,
  applicable: readonly AttributeDefinition[],
  memberships: readonly string[],
  categories: ReadonlyMap<string, ProductGiftCategory>,
): ProductGiftField[] {
  const ancestors = new Set<string>();
  for (const membership of memberships) {
    let id: string | null = membership;
    while (id && !ancestors.has(id)) {
      const category: ProductGiftCategory | undefined = categories.get(id);
      if (!category) break;
      ancestors.add(id);
      id = category.parentId;
    }
  }
  return fieldCodes.flatMap((code) => {
    const definition = applicable.find(
      (item) =>
        item.code === code &&
        item.source === 'MANUAL' &&
        (item.kind === 'SELECT' || item.kind === 'MULTI_SELECT'),
    );
    if (!definition) return [];
    const configured = new Set(definition.options.map((option) => option.code));
    const choices = (settings?.options[groups[code]] ?? []).flatMap((option) => {
      const currentRecipient = option.value.startsWith(currentRecipientPrefix);
      if (code === 'gift-recipient' && !currentRecipient) return [];
      if (code === 'intended-for' && currentRecipient) return [];
      const optionCode =
        code === 'gift-recipient'
          ? option.value.slice(currentRecipientPrefix.length)
          : option.value;
      const allowed =
        !option.categoryIds?.length || option.categoryIds.some((id) => ancestors.has(id));
      return allowed && configured.has(optionCode)
        ? [{ code: optionCode, label: option.label }]
        : [];
    });
    return [{ definition, choices }];
  });
}

export function giftValueCodes(value: AttributeValue | null | undefined): readonly string[] {
  return value?.optionCodes ?? (value?.optionCode ? [value.optionCode] : []);
}

export function giftCodesForSave(
  field: ProductGiftField,
  input: readonly string[],
  saved: readonly string[],
): string[] {
  const registered = new Set(field.definition.options.map(({ code }) => code));
  const allowed = new Set(field.choices.map(({ code }) => code));
  return input.filter(
    (code) => registered.has(code) && (allowed.has(code) || saved.includes(code)),
  );
}
