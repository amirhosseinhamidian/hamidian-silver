import type { components } from '@hamidian/contracts';

type Attribute = components['schemas']['PublicTypedCatalogAttributeDto'];

const number = new Intl.NumberFormat('fa-IR', { maximumFractionDigits: 3 });
const units: Record<Attribute['unit'], string> = {
  NONE: '',
  MILLIMETER: ' میلی‌متر',
  GRAM: ' گرم',
  SIZE: '',
  PER_MILLE: ' در هزار',
  BAR: ' بار',
};

function formatAttribute({ kind, unit, value, options }: Attribute): string {
  const label = (code: string) => options.find((option) => option.code === code)?.label;
  switch (kind) {
    case 'SELECT':
      return value.optionCode === undefined ? '' : (label(value.optionCode) ?? '');
    case 'MULTI_SELECT':
      return (value.optionCodes ?? []).map(label).filter(Boolean).join('، ');
    case 'BOOLEAN':
      return value.boolean === undefined ? '' : value.boolean ? 'بله' : 'خیر';
    case 'NUMBER':
      return value.number === undefined ? '' : number.format(value.number) + units[unit];
    case 'RANGE':
      return value.min === undefined || value.max === undefined
        ? ''
        : `${number.format(value.min)} تا ${number.format(value.max)}${units[unit]}`;
  }
}

export function productAttributeFeatures(
  typedAttributes: readonly Attribute[],
  attributes: readonly { key: string; value: string }[],
  alreadyDisplayed: (key: string) => boolean,
): [string, string][] {
  const replacedKeys = new Set<string>();
  const displayed: [string, string][] = [];
  for (const attribute of typedAttributes) {
    if (!attribute.showOnProductPage || alreadyDisplayed(attribute.label)) continue;
    const text = formatAttribute(attribute);
    if (!text) continue;
    displayed.push([attribute.label, text]);
    attribute.replacesTextKeys?.forEach((key) => replacedKeys.add(key));
  }
  for (const { key, value } of attributes) {
    if (!alreadyDisplayed(key) && !replacedKeys.has(key)) displayed.push([key, value]);
  }
  return displayed;
}
