import { describe, expect, it } from 'vitest';

import type { AttributeDefinition } from './catalog-attribute-model';
import { previewProductAttributes } from './product-attribute-preview';
import { normalizeProductAttributeKey, parseProductAttributesText } from './product-attributes';

const fineness: AttributeDefinition = {
  code: 'silver-fineness',
  label: 'عیار نقره',
  kind: 'NUMBER',
  unit: 'PER_MILLE',
  source: 'MANUAL',
  version: 3,
  isActive: true,
  isRequired: false,
  sortOrder: 1,
  categoryIds: ['rings'],
  excludedCategoryIds: [],
  options: [],
  legacyTextKeys: ['عیار'],
  legacyMappings: [{ legacyValue: 'استرلینگ تأییدشده', value: { number: 925, unit: 'PER_MILLE' } }],
};

const style: AttributeDefinition = {
  ...fineness,
  code: 'gift-style',
  label: 'سبک هدیه',
  kind: 'MULTI_SELECT',
  unit: 'NONE',
  options: [
    { code: 'classic', label: 'کلاسیک' },
    { code: 'minimal', label: 'مینیمال' },
    { code: 'romantic', label: 'رمانتیک' },
  ],
  legacyTextKeys: [],
  legacyMappings: [],
};

const context = {
  definitions: [fineness, style],
  applicable: [fineness, style],
  gifts: [{ definition: style, choices: style.options.slice(0, 2) }],
  textAttributes: [],
  typedInputs: {},
  giftInputs: {},
  stored: new Map(),
  appliedVersions: new Map(),
};

function preview(
  input: string,
  overrides: Partial<Parameters<typeof previewProductAttributes>[1]> = {},
) {
  const result = previewProductAttributes(input, { ...context, ...overrides });
  if (!result.ok) throw new Error(result.message);
  return result;
}

describe('product attribute quick input', () => {
  it('splits at the first colon and preserves the original line numbers and free-text content', () => {
    expect(
      parseProductAttributesText(
        'جنس نقره: نقره ۹۲۵\r\n\r\nنحوه نگهداری： جعبه: در بسته\u2028عیار:',
      ),
    ).toEqual({
      ok: true,
      rows: [
        { line: 1, key: 'جنس نقره', value: 'نقره ۹۲۵' },
        { line: 3, key: 'نحوه نگهداری', value: 'جعبه: در بسته' },
        { line: 4, key: 'عیار', value: '', error: expect.stringContaining('مقدار خالی') },
      ],
    });
  });

  it('normalizes Arabic/Persian characters, digits, whitespace and approved separators for Registry resolution', () => {
    expect(normalizeProductAttributeKey('  Metal   TYPE ٢۵ ')).toBe('metal type 25');
    const { rows } = preview('عيار   نقره： ٩۲5 در  هزار\nسبك هدیه: كلاسيك؛ minimal');
    expect(rows).toMatchObject([
      {
        status: 'add',
        change: { code: 'silver-fineness', version: 3, value: { number: 925, unit: 'PER_MILLE' } },
      },
      {
        status: 'add',
        change: {
          kind: 'gift',
          code: 'gift-style',
          value: { optionCodes: ['classic', 'minimal'] },
        },
      },
    ]);
  });

  it('marks every duplicate destination and reports the other source line, even across aliases', () => {
    const { rows } = preview(
      'عيار: ۹۲۵\n\nsilver-fineness: \nعیار نقره: ۹۵۰\nنام ۲: یک\nنام ٢: دو',
    );
    expect(rows.map(({ status }) => status)).toEqual(Array(5).fill('duplicate'));
    expect(rows[0]?.message).toContain('۳، ۴');
    expect(rows[3]?.message).toContain('۶');
    expect(rows.every(({ change }) => !change)).toBe(true);
  });

  it('rejects wrong units, invalid limits, disabled or repeated options and unavailable scopes', () => {
    expect(preview('عیار: ۹۲۵ گرم').rows[0]).toMatchObject({
      status: 'invalid',
      message: expect.stringContaining('واحد نامعتبر'),
    });
    expect(preview('عیار: ۹۲۵٫۵').rows[0]).toMatchObject({
      status: 'invalid',
      message: expect.stringContaining('حدود مجاز'),
    });
    for (const input of ['مینیمال,رمانتیک', 'مینیمال، minimal', 'مینیمال؛', 'مین']) {
      expect(preview(`سبک هدیه: ${input}`).rows[0]).toMatchObject({ status: 'invalid' });
    }
    expect(preview('عیار: ۹۲۵', { applicable: [style] }).rows[0]).toMatchObject({
      status: 'invalid',
      message: expect.stringContaining('دسته'),
    });
  });

  it('accepts explicit Registry mappings but requires a code for ambiguous labels', () => {
    expect(preview('عیار نقره: استرلینگ تأییدشده').rows[0]).toMatchObject({
      status: 'add',
      change: { value: { number: 925, unit: 'PER_MILLE' } },
    });
    const another = { ...fineness, code: 'second-fineness', legacyTextKeys: [] };
    const overrides = { definitions: [fineness, another], applicable: [fineness, another] };
    expect(preview('عیار نقره: ۹۲۵', overrides).rows[0]).toMatchObject({ status: 'invalid' });
    expect(preview('silver-fineness: ۹۲۵', overrides).rows[0]).toMatchObject({ status: 'add' });
  });

  it('validates range values and boolean tokens and keeps variant-owned attributes separate', () => {
    const range: AttributeDefinition = {
      ...fineness,
      code: 'height-range',
      kind: 'RANGE',
      unit: 'MILLIMETER',
      label: 'بازه ارتفاع',
      legacyMappings: [],
    };
    const boolean: AttributeDefinition = {
      ...fineness,
      code: 'has-stone',
      kind: 'BOOLEAN',
      unit: 'NONE',
      label: 'نگین دارد',
      legacyMappings: [],
    };
    const variant: AttributeDefinition = {
      ...range,
      code: 'variant-length',
      source: 'VARIANT_LENGTH',
      label: 'طول تنوع',
      legacyTextKeys: [],
    };
    const definitions = [range, boolean, variant];
    const { rows } = preview(
      'بازه ارتفاع: ٢٫۵..۵ میلی‌متر\nنگین دارد: FALSE\nطول تنوع: ۱۲\nبرند: الف',
      {
        definitions,
        applicable: definitions,
      },
    );
    expect(rows).toMatchObject([
      { status: 'add', change: { value: { min: 2.5, max: 5, unit: 'MILLIMETER' } } },
      { status: 'add', change: { value: { boolean: false } } },
      { status: 'invalid' },
      { status: 'invalid' },
    ]);
    expect(
      preview('بازه ارتفاع: ۸..۵', { definitions, applicable: definitions }).rows[0],
    ).toMatchObject({
      status: 'invalid',
    });
  });

  it('never proposes a clear and reports unchanged values across equivalent numbers and option order', () => {
    const { rows } = preview(
      'عیار: ٩٢٥\nسبک هدیه: minimal، classic\nسطر بدون جداکننده\nمقدار تهی:',
      {
        typedInputs: { [fineness.code]: { text: '۹۲۵' } },
        giftInputs: { [style.code]: ['minimal', 'classic'] },
      },
    );
    expect(rows.map(({ status }) => status)).toEqual(['same', 'same', 'invalid', 'invalid']);
    expect(rows.every(({ change }) => !change)).toBe(true);
  });

  it('shows old revisions and requires another review when a draft was applied under a different definition', () => {
    const old = {
      definition: { ...fineness, version: 2 },
      definitionVersion: 2,
      revision: 6,
      legacyValue: null,
      value: { number: 925, unit: 'PER_MILLE' },
    } as const;
    const stored = new Map([[fineness.code, old]]);
    expect(preview('عیار: ۹۲۵', { stored }).rows[0]).toMatchObject({
      status: 'replace',
      previous: expect.stringContaining('نسخهٔ ۲'),
      change: { version: 3, revision: 6 },
    });
    const revised = preview('عیار: ۹۲۵', {
      stored,
      typedInputs: { [fineness.code]: { text: '925' } },
      appliedVersions: new Map([[fineness.code, { version: 2, revision: 5 }]]),
    });
    expect(revised.rows[0]).toMatchObject({
      status: 'replace',
      message: expect.stringContaining('دادهٔ ثبت‌شده تغییر کرده'),
      change: { version: 3, revision: 6 },
    });
  });

  it('offers text without a mapping explicitly and counts capacity independently from structured attributes', () => {
    const textAttributes = Array.from({ length: 30 }, (_, index) => ({
      id: String(index),
      key: `ویژگی ${index}`,
      value: 'ثبت‌شده',
    }));
    const result = preview('ویژگی ۲: تازه\nنام دیگر: متن\nعیار: ۹۲۵', { textAttributes });
    expect(result.freeTextSlots).toBe(0);
    expect(result.rows).toMatchObject([
      { status: 'replace', previous: 'ثبت‌شده', change: { kind: 'text', id: '2' } },
      { status: 'unknown', change: { kind: 'text' } },
      { status: 'add', change: { kind: 'typed' } },
    ]);
  });
});
