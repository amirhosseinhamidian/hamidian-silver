import { describe, expect, it } from 'vitest';

import type { AttributeDefinition } from './catalog-attribute-model';
import {
  previewProductPaste,
  type ProductPasteFields,
  type ProductPasteVariant,
} from './product-paste-preview';
import { parseProductPaste, PRODUCT_PASTE_EXAMPLE } from './product-paste-template';

const group = {
  id: 'group',
  name: 'سایز انگشتر',
  code: 'RING',
  selectionLabel: 'سایز',
  cartLabel: 'سایز',
  sortOrder: 1,
  active: true,
};
const size = (code: string) => ({
  id: 'size-' + code,
  code,
  label: code,
  groupId: group.id,
  sortOrder: 1,
  active: true,
  group,
});
const parent = { id: 'rings', name: 'انگشتر', active: true, parentId: null };
const necklace = { id: 'necklaces', name: 'گردنبند', active: true, parentId: null };
const data = {
  product: null,
  brands: [{ id: 'brand', name: 'نمونه' }],
  countries: [],
  categories: [parent, necklace, { id: 'old', name: 'بازنشسته', active: false, parentId: null }],
  sizes: [size('52'), size('54')],
  sizeGroups: [group],
};
const fields: ProductPasteFields = {
  kind: '',
  name: '',
  slug: '',
  shortDescription: '',
  description: '',
  salePriceToman: '',
  compareAtPriceToman: '',
  brandId: 'none',
  countryId: 'none',
  defaultPlatingType: 'none',
};
const variant: ProductPasteVariant = {
  id: 'initial-row',
  inventoryMode: 'OWN',
  sku: '',
  name: '',
  sizeId: 'none',
  weightGrams: '',
  lengthMm: '',
  salePriceToman: '',
  compareAtPriceToman: '',
};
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
  categoryIds: [parent.id],
  excludedCategoryIds: [],
  options: [],
  legacyMappings: [],
};

const context: Parameters<typeof previewProductPaste>[1] = {
  mode: 'create',
  data,
  fields,
  seo: { title: '', description: '' },
  categories: [],
  primaryCategoryId: 'auto',
  sizeGroupId: 'none',
  sizeMode: 'NONE',
  variants: [variant],
  attributesAvailable: true,
  attributeContext: (categories) => ({
    definitions: [fineness],
    applicable: categories.includes(parent.id) ? [fineness] : [],
    gifts: [],
    stored: new Map(),
    typedInputs: {},
    giftInputs: {},
    appliedVersions: new Map(),
    textAttributes: [],
  }),
};

describe('PF/1 product paste', () => {
  it('parses the approved version, source lines, multiline content and separate variant blocks', () => {
    const result = parseProductPaste(
      '\uFEFFPF/1\r\n[محصول]\r\nنام： انگشتر\r\n[توضیح کامل]\r\nخط: اول\r\n\r\nخط دوم\r\n[تنوع ۵۲]\r\nSKU: A52\r\n[تنوع 54]\r\nSKU: A54',
    );
    expect(result).toMatchObject({
      ok: true,
      issues: [],
      product: [{ key: 'نام', value: 'انگشتر', line: 3 }],
      description: { line: 4, value: 'خط: اول\n\nخط دوم' },
      variants: [
        { key: '52', fields: [{ key: 'SKU', value: 'A52', line: 9 }] },
        { key: '54', fields: [{ key: 'SKU', value: 'A54', line: 11 }] },
      ],
    });
    expect(parseProductPaste('\nPF/2\n[محصول]\nنام: الف')).toMatchObject({
      ok: false,
      issue: { line: 2, label: 'نسخهٔ قالب' },
    });
  });

  it('reports both source sections for repeated IDs and blocks unsupported sections', () => {
    const result = parseProductPaste(
      'PF/1\n[محصول]\nنام: الف\n[تصاویر]\nلینک: فایل\n[تنوع ۵۲]\nSKU: A52\n[تنوع 52]\nSKU: B52',
    );
    expect(result).toMatchObject({
      ok: true,
      variants: [],
      issues: expect.arrayContaining([
        { line: 4, label: 'تصاویر', message: expect.any(String) },
        { line: 6, label: 'تنوع ۵۲', message: expect.stringContaining('۸') },
        { line: 8, label: 'تنوع 52', message: expect.stringContaining('۶') },
      ]),
    });
  });

  it('resolves the full sample, uses proposed category scope for PF-05, and keeps stock preview-only', () => {
    const plan = previewProductPaste(PRODUCT_PASTE_EXAMPLE, context);
    expect(plan).toMatchObject({
      fields: {
        name: 'انگشتر نقره آذر',
        slug: 'azar-silver-ring',
        salePriceToman: '1800000',
        kind: 'JEWELRY',
      },
      seo: { title: 'انگشتر نقره آذر' },
      categories: ['rings'],
      sizeGroupId: 'group',
      variants: [
        {
          id: 'initial-row',
          key: '52',
          fields: { sku: 'AZAR-52', sizeId: 'size-52', weightGrams: '3.8', lengthMm: '24' },
        },
        {
          key: '54',
          fields: {
            sku: 'AZAR-54',
            sizeId: 'size-54',
            weightGrams: '4.05',
            salePriceToman: '1950000',
          },
        },
      ],
      attributes: [
        { change: { code: 'silver-fineness', value: { number: 925, unit: 'PER_MILLE' } } },
      ],
    });
    expect(plan.rows).toContainEqual(
      expect.objectContaining({
        label: expect.stringContaining('موجودی اولیه'),
        status: 'warning',
        proposed: '0',
      }),
    );
    expect(plan.variants[0]?.fields).not.toHaveProperty('stock');
  });

  it('keeps current values for blanks, malformed or duplicate fields, unknown reference records and restricted operations', () => {
    const text = [
      'PF/1',
      '[محصول]',
      'نام:',
      'اسلاگ: انگشتر',
      'برند: نامعلوم',
      'دسته‌ها: بازنشسته',
      'قیمت پیش‌فرض: ۱٬۲۳ تومان',
      'وضعیت: ACTIVE',
      'آبکاری پیش‌فرض: RHODIUM',
      'توضیح کوتاه: خوب',
      ' توضیح   کوتاه : تازه',
      '[ویژگی‌ها]',
      'نحوه نگهداری: دور از رطوبت',
      '[هدیه‌یاب]',
      'نام ناشناخته: چیزی',
      '[تنوع base]',
      'موجودی اولیه: -1',
      '[سئو]',
      'عنوان: تازه',
      'canonical: /products/another',
    ].join('\n');
    const plan = previewProductPaste(text, {
      ...context,
      mode: 'edit',
      fields: { ...fields, name: 'حفظ شود', slug: 'old-slug' },
      seo: { title: 'فعلی', description: 'توضیح حفظ شود' },
      categories: ['necklaces'],
    });
    expect(plan.fields).toEqual({ defaultPlatingType: 'RHODIUM' });
    expect(plan.seo).toEqual({ title: 'تازه' });
    expect(plan.categories).toBeUndefined();
    expect(plan.variants).toEqual([]);
    expect(plan.optionalText.map(({ key }) => key)).toEqual(['نحوه نگهداری']);
    expect(plan.rows.filter(({ status }) => status === 'invalid').map(({ line }) => line)).toEqual([
      3, 4, 5, 6, 7, 10, 11, 17,
    ]);
    expect(plan.rows).toContainEqual(
      expect.objectContaining({ label: 'سئو · عنوان', previous: 'فعلی', status: 'replace' }),
    );
  });

  it('adds selected categories without clearing the ones omitted, and matches exact active reference codes', () => {
    const plan = previewProductPaste(
      'PF/1\n[محصول]\nدسته‌ها: انگشتر؛ انگشتر\nدستهٔ اصلی: انگشتر\nبرند: نمونه\nقیمت پیش‌فرض: ۱٬۸۰۰٬۰۰۰ تومان',
      {
        ...context,
        categories: ['necklaces'],
      },
    );
    expect(plan.categories).toEqual(['necklaces', 'rings']);
    expect(plan.primaryCategoryId).toBe('rings');
    expect(plan.fields).toEqual({ brandId: 'brand', salePriceToman: '1800000' });
  });

  it('rejects invalid compare-at prices while keeping other valid changes available', () => {
    const plan = previewProductPaste(
      [
        'PF/1',
        '[محصول]',
        'قیمت قبل از تخفیف پیش‌فرض: ۱۰۰۰',
        'نام: انگشتر',
        '[تنوع base]',
        'SKU: A1',
        'قیمت قبل از تخفیف: ۹۰۰',
        'وزن: ۳٫۲۵',
      ].join('\n'),
      { ...context, fields: { ...fields, salePriceToman: '۱٬۰۰۰' } },
    );
    expect(plan.fields).toEqual({ name: 'انگشتر' });
    expect(plan.variants[0]?.fields).toEqual({ sku: 'A1', weightGrams: '3.25' });
    expect(plan.rows.filter(({ status }) => status === 'invalid').map(({ line }) => line)).toEqual([
      3, 7,
    ]);
  });

  it('reuses pasted draft row identity, preserves fields omitted and rejects ambiguous SKU/size matches', () => {
    const a = {
      ...variant,
      id: 'a',
      pasteKey: 'first',
      sku: 'A',
      sizeId: 'size-52',
      lengthMm: '48',
    };
    const b = { ...variant, id: 'b', pasteKey: 'second', sku: 'B', sizeId: 'size-54' };
    const sized = {
      ...context,
      sizeMode: 'SIZED' as const,
      sizeGroupId: group.id,
      variants: [a, b],
    };
    const updated = previewProductPaste(
      'PF/1\n[تنوع first]\nوزن: ٣٫۸۰\n[تنوع second]\nSKU: B',
      sized,
    );
    expect(updated.variants).toEqual([{ id: 'a', key: 'first', fields: { weightGrams: '3.8' } }]);
    const conflict = previewProductPaste('PF/1\n[تنوع first]\nSKU: B\n[تنوع ۵۶]\nSKU: C', sized);
    expect(conflict.variants).toEqual([]);
    expect(conflict.rows.filter(({ status }) => status === 'invalid')).toHaveLength(2);
    const repeated = previewProductPaste('PF/1\n[تنوع a]\nSKU: same\n[تنوع b]\nSKU: SAME', context);
    expect(repeated.variants).toEqual([]);
    expect(repeated.rows.filter(({ status }) => status === 'invalid')).toHaveLength(2);
  });
});
