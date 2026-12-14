import type { ProductFormData } from './catalog-data';
import type { ProductSizeMode } from './catalog-model';
import {
  previewProductAttributeRows,
  type ProductAttributeContext,
  type ProductAttributePreviewRow,
} from './product-attribute-preview';
import {
  normalizeProductAttributeKey as normalize,
  type ProductAttributeLine,
} from './product-attributes';
import { parseProductPaste, type ParsedProductPaste } from './product-paste-template';
import { INVALID_PRODUCT_SLUG, isValidProductSlug } from './product-identity';
import { formatAdminInteger, toAsciiDigits, toPersianDigits } from '@/lib/presentation/formatters';

export const PRODUCT_PLATING_OPTIONS = [
  { value: 'none', label: 'بدون آبکاری پیش‌فرض' },
  { value: 'RHODIUM', label: 'آبکاری رودیوم' },
  { value: 'GOLD', label: 'آبکاری طلایی' },
  { value: 'ROSE_GOLD', label: 'آبکاری رزگلد' },
] as const;

export const PRODUCT_KIND_OPTIONS = [
  { value: 'JEWELRY', label: 'زیورآلات' },
  { value: 'ACCESSORY', label: 'لوازم جانبی' },
  { value: 'OTHER', label: 'سایر کالاها' },
  { value: 'WATCH', label: 'ساعت' },
] as const;

export type ProductPasteFields = Record<
  | 'kind'
  | 'name'
  | 'slug'
  | 'shortDescription'
  | 'description'
  | 'salePriceToman'
  | 'compareAtPriceToman'
  | 'brandId'
  | 'countryId'
  | 'defaultPlatingType',
  string
>;
type SeoFields = Record<'title' | 'description', string>;
type VariantFields = Record<
  'sku' | 'name' | 'sizeId' | 'weightGrams' | 'lengthMm' | 'salePriceToman' | 'compareAtPriceToman',
  string
>;
export type ProductPasteVariant = VariantFields & {
  id: string;
  pasteKey?: string;
  inventoryMode: 'OWN' | 'COMPONENTS';
};
type VariantPatch = { id?: string; key: string; fields: Partial<VariantFields> };

type Diff = {
  line: number;
  label: string;
  status: 'add' | 'replace' | 'same' | 'warning' | 'invalid';
  previous?: string;
  proposed?: string;
  message?: string;
};

export type ProductPastePlan = {
  rows: Diff[];
  fields: Partial<ProductPasteFields>;
  seo: Partial<SeoFields>;
  categories?: string[];
  primaryCategoryId?: string;
  sizeGroupId?: string;
  variants: VariantPatch[];
  attributes: ProductAttributePreviewRow[];
  optionalText: ProductAttributePreviewRow[];
  freeTextSlots: number;
};

type PasteContext = {
  mode: 'create' | 'edit';
  data: ProductFormData;
  fields: ProductPasteFields;
  seo: SeoFields;
  categories: readonly string[];
  primaryCategoryId: string;
  sizeGroupId: string;
  sizeMode: ProductSizeMode;
  variants: readonly ProductPasteVariant[];
  attributeContext: (categories: readonly string[]) => ProductAttributeContext;
  attributesAvailable: boolean;
};

type Lookup = { id: string; name: string; code?: string };
type ProductDoc = Extract<ParsedProductPaste, { ok: true }>;
type VariantBlock = ProductDoc['variants'][number];

const MAX_DB_INTEGER = 2_147_483_647;
const productKeys = {
  'نوع کالا': 'kind',
  نام: 'name',
  اسلاگ: 'slug',
  'توضیح کوتاه': 'shortDescription',
  'توضیح کامل': 'description',
  'قیمت پیش‌فرض': 'salePriceToman',
  'قیمت قبل از تخفیف پیش‌فرض': 'compareAtPriceToman',
  برند: 'brandId',
  'کشور سازنده': 'countryId',
  'آبکاری پیش‌فرض': 'defaultPlatingType',
  دسته‌ها: 'categories',
  'دستهٔ اصلی': 'primaryCategoryId',
  'گروه سایز': 'sizeGroupId',
} as const;

const variantKeys = {
  SKU: 'sku',
  'نام تنوع': 'name',
  سایز: 'sizeId',
  وزن: 'weightGrams',
  طول: 'lengthMm',
  'قیمت فروش': 'salePriceToman',
  'قیمت قبل از تخفیف': 'compareAtPriceToman',
  'موجودی اولیه': 'stock',
} as const;

const seoKeys = { عنوان: 'title', توضیح: 'description' } as const;

function fieldMap<T extends string>(keys: Record<string, T>): ReadonlyMap<string, T> {
  return new Map(Object.entries(keys).map(([label, key]) => [normalize(label), key]));
}

const productFields = fieldMap(productKeys);
const variantFields = fieldMap(variantKeys);
const seoFields = fieldMap(seoKeys);

function lookup(text: string, values: readonly Lookup[]): Lookup {
  const key = normalize(text);
  const explicit = values.filter(
    ({ id, code }) => normalize(id) === key || (code && normalize(code) === key),
  );
  if (explicit.length === 1) return explicit[0];
  if (explicit.length > 1)
    throw new Error('این کد میان چند رکورد مشترک است. شناسهٔ دقیق را وارد کنید.');
  const matches = values.filter(({ name }) => normalize(name) === key);
  if (matches.length > 1) throw new Error('نام چند رکورد دارد. شناسه یا کد دقیق را وارد کنید.');
  if (!matches.length) throw new Error('رکورد معتبری با این نام یا کد وجود ندارد.');
  return matches[0];
}

function integer(value: string, min = 0, max = MAX_DB_INTEGER): string {
  const text = toAsciiDigits(value.trim());
  if (!/^\d+$/u.test(text)) throw new Error('عدد صحیح وارد کنید.');
  const number = Number(text);
  if (number < min || number > max) throw new Error('عدد خارج از محدودهٔ مجاز است.');
  return String(number);
}

function toman(text: string): string {
  const amount = toAsciiDigits(text.trim())
    .replace(/\s+تومان$/u, '')
    .replace(/٬/gu, ',');
  if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)$/u.test(amount))
    throw new Error('مبلغ صحیح به تومان وارد کنید.');
  return integer(amount.replace(/,/gu, ''));
}

function weight(text: string): string {
  const value = toAsciiDigits(text.replace(/\s+گرم$/u, '')).replace('٫', '.');
  if (!/^\d+(?:\.\d{1,3})?$/u.test(value) || Number(value) > 9_999_999.999) {
    throw new Error('وزن گرم با حداکثر سه رقم اعشار وارد کنید.');
  }
  return String(Number(value));
}

function checkLength(text: string, max: number): string {
  if (text.length > max) throw new Error(`حداکثر ${formatAdminInteger(max)} نویسه مجاز است.`);
  return text;
}

function readFields<T extends string>(
  lines: readonly ProductAttributeLine[],
  keys: ReadonlyMap<string, T>,
  rows: Diff[],
  prefix = '',
): Map<T, ProductAttributeLine> {
  const found = new Map<T, ProductAttributeLine[]>();
  for (const original of lines) {
    const key = keys.get(normalize(original.key));
    const row = { ...original, key: prefix + (original.key || 'بدون کلید') };
    if (!key) {
      rows.push({
        line: row.line,
        label: row.key,
        status: 'warning',
        proposed: row.value,
        message: row.error ?? 'این فیلد در قالب PF/1 قابل اعمال نیست.',
      });
      continue;
    }
    const group = found.get(key) ?? [];
    group.push(row);
    found.set(key, group);
  }
  const clean = new Map<T, ProductAttributeLine>();
  for (const [key, items] of found) {
    for (const row of items) {
      if (items.length > 1) {
        const others = items
          .filter(({ line }) => line !== row.line)
          .map(({ line }) => formatAdminInteger(line));
        rows.push({
          line: row.line,
          label: row.key,
          status: 'invalid',
          message: `این فیلد در سطر «${others.join('، ')}» نیز آمده است.`,
        });
      } else if (row.error || !row.value) {
        rows.push({
          line: row.line,
          label: row.key,
          status: 'invalid',
          message: row.error ?? 'مقدار خالی است. مقدار فعلی حفظ می‌شود.',
        });
      } else clean.set(key, row);
    }
  }
  return clean;
}

function warning(rows: Diff[], row: ProductAttributeLine, message: string, invalid = true) {
  rows.push({
    line: row.line,
    label: row.key,
    proposed: row.value,
    message,
    status: invalid ? 'invalid' : 'warning',
  });
}

function resolve<T>(
  rows: Diff[],
  row: ProductAttributeLine,
  get: (value: string) => T,
): T | undefined {
  try {
    return get(row.value);
  } catch (error) {
    warning(rows, row, error instanceof Error ? error.message : 'مقدار معتبر نیست.');
  }
}

function diff(
  rows: Diff[],
  row: ProductAttributeLine,
  previous: string,
  proposed: string,
  same: boolean,
): boolean {
  rows.push({
    line: row.line,
    label: row.key,
    status: same ? 'same' : previous ? 'replace' : 'add',
    previous,
    proposed,
  });
  return !same;
}

function comparableNumber(value: string): string {
  const raw = toAsciiDigits(value.trim()).replace(/[٬,]/gu, '').replace('٫', '.');
  return raw && /^\d+(?:\.\d+)?$/u.test(raw) ? String(Number(raw)) : raw;
}

const priceKeys = ['salePriceToman', 'compareAtPriceToman'] as const;
type PriceFields = Partial<Pick<VariantFields, (typeof priceKeys)[number]>>;

function displayPrice(value: string): string {
  const amount = comparableNumber(value);
  return /^\d+$/u.test(amount) ? `${formatAdminInteger(Number(amount))} تومان` : value;
}

function rejectInvalidPricePair(
  changes: PriceFields,
  fallback: PriceFields,
  source: ReadonlyMap<string, ProductAttributeLine>,
  rows: Diff[],
) {
  const [sale, compare] = priceKeys.map((key) =>
    comparableNumber(changes[key] ?? fallback[key] ?? ''),
  );
  if (!sale || !compare || !(Number(compare) <= Number(sale))) return;
  for (const key of priceKeys) {
    if (changes[key] === undefined) continue;
    delete changes[key];
    const row = rows.find((item) => item.line === source.get(key)?.line);
    if (row) {
      row.status = 'invalid';
      row.message = 'قیمت قبل از تخفیف باید بیشتر از قیمت فروش باشد.';
    }
  }
}

function referenceLabel(values: readonly Lookup[], id: string): string {
  return id === 'none' || id === 'auto' ? '' : (values.find((item) => item.id === id)?.name ?? id);
}

function productValue(key: keyof ProductPasteFields, text: string, context: PasteContext): string {
  switch (key) {
    case 'kind':
    case 'brandId':
    case 'countryId':
    case 'defaultPlatingType':
      return lookup(text, references(key, context)).id;
    case 'name':
      return checkLength(text, 200);
    case 'slug':
      if (!isValidProductSlug(text)) throw new Error(INVALID_PRODUCT_SLUG);
      return checkLength(text, 220);
    case 'shortDescription':
      if (text.split(/\s+/u).length > 7) throw new Error('توضیح کوتاه حداکثر ۷ واژه می‌پذیرد.');
      return checkLength(text, 120);
    case 'salePriceToman':
    case 'compareAtPriceToman':
      return toman(text);
    case 'description':
      return text;
  }
}

function references(key: keyof ProductPasteFields, context: PasteContext): readonly Lookup[] {
  switch (key) {
    case 'kind':
      return PRODUCT_KIND_OPTIONS.filter(({ value }) => value !== 'WATCH').map(
        ({ value, label }) => ({ id: value, code: value, name: label }),
      );
    case 'brandId':
      return context.data.brands;
    case 'countryId':
      return context.data.countries;
    case 'defaultPlatingType':
      return PRODUCT_PLATING_OPTIONS.filter(({ value }) => value !== 'none').map(
        ({ value, label }) => ({
          id: value,
          code: value,
          name: label,
        }),
      );
    default:
      return [];
  }
}

function displayProductValue(
  context: PasteContext,
  key: keyof ProductPasteFields,
  value: string,
): string {
  if (key === 'salePriceToman' || key === 'compareAtPriceToman') return displayPrice(value);
  const choices = references(key, context);
  return choices.length > 0 ? referenceLabel(choices, value) : value;
}

function displayVariantValue(
  context: PasteContext,
  key: keyof VariantFields,
  value: string,
): string {
  switch (key) {
    case 'sizeId':
      return value === 'none'
        ? ''
        : (context.data.sizes.find((size) => size.id === value)?.label ?? value);
    case 'weightGrams':
      return value ? `${toPersianDigits(value)} گرم` : '';
    case 'lengthMm':
      return value ? `${toPersianDigits(value)} میلی‌متر` : '';
    case 'compareAtPriceToman':
    case 'salePriceToman':
      return displayPrice(value);
    default:
      return value;
  }
}

function sizeValue(text: string, groupId: string, context: PasteContext): string {
  return lookup(
    text,
    context.data.sizes
      .filter((size) => size.groupId === groupId && size.active)
      .map(({ id, code, label }) => ({ id, code, name: label })),
  ).id;
}

function variantValue(
  key: keyof VariantFields,
  text: string,
  groupId: string,
  context: PasteContext,
): string {
  switch (key) {
    case 'sku':
      return checkLength(text, 100);
    case 'name':
      return checkLength(text, 150);
    case 'sizeId':
      if (groupId === 'none') throw new Error('ابتدا گروه سایز فعال را مشخص کنید.');
      return sizeValue(text, groupId, context);
    case 'weightGrams':
      return weight(text);
    case 'lengthMm':
      return integer(text.replace(/\s+میلی[\s\u200c-]*متر$/u, ''), 1, 100_000);
    case 'salePriceToman':
    case 'compareAtPriceToman':
      return toman(text);
  }
}

function matchVariant(
  block: VariantBlock,
  proposed: Partial<VariantFields>,
  variants: readonly ProductPasteVariant[],
) {
  return variants.filter(
    (item) =>
      item.pasteKey === block.key ||
      (proposed.sku && proposed.sku.toLowerCase() === item.sku.trim().toLowerCase()) ||
      (proposed.sizeId && proposed.sizeId === item.sizeId),
  );
}

function isBlankVariant(row: ProductPasteVariant) {
  return (
    !row.pasteKey &&
    row.inventoryMode === 'OWN' &&
    row.sizeId === 'none' &&
    Object.entries(row)
      .filter(([key]) =>
        [
          'sku',
          'name',
          'weightGrams',
          'lengthMm',
          'salePriceToman',
          'compareAtPriceToman',
        ].includes(key),
      )
      .every(([, value]) => !value?.trim())
  );
}

function previewVariants(
  blocks: ProductDoc['variants'],
  context: PasteContext,
  plan: ProductPastePlan,
  groupFailed: boolean,
) {
  const groupId = plan.sizeGroupId ?? context.sizeGroupId;
  const sized = Boolean(plan.sizeGroupId) || context.sizeMode === 'SIZED';
  const candidates = blocks.flatMap((block) => {
    const label = `تنوع ${block.key}`;
    const groupRow = { line: block.line, key: label, value: '' };
    const prefix = label + ' · ';
    const fields = readFields(block.fields, variantFields, plan.rows, prefix);
    const stock = fields.get('stock');
    if (stock) {
      const proposed = resolve(plan.rows, stock, integer);
      if (proposed !== undefined) {
        warning(
          plan.rows,
          { ...stock, value: proposed },
          'این تعداد فقط پیشنهاد است. ثبت موجودی از مسیر دارای مجوز انبار انجام می‌شود.',
          false,
        );
      }
    }
    if (context.mode === 'edit' || groupFailed) {
      warning(
        plan.rows,
        groupRow,
        context.mode === 'edit'
          ? 'ویرایش تنوع ذخیره‌شده از بخش تنوع و سایزبندی انجام می‌شود.'
          : 'ابتدا گروه سایز معتبر و سازگار را مشخص کنید.',
        false,
      );
      return [];
    }
    const rowsByKey = new Map<keyof VariantFields, ProductAttributeLine>();
    const proposed: Partial<VariantFields> = {};
    let invalidIdentity = false;
    for (const [key, row] of fields) {
      if (key === 'stock') continue;
      const value = resolve(plan.rows, row, (text) =>
        variantValue(key, text, sized ? groupId : 'none', context),
      );
      if (value !== undefined) {
        proposed[key] = value;
        rowsByKey.set(key, row);
      } else if (key === 'sku' || key === 'sizeId') invalidIdentity = true;
    }
    const identityProblem = plan.rows.some(
      (row) =>
        row.status === 'invalid' && (row.label === prefix + 'SKU' || row.label === prefix + 'سایز'),
    );
    if (invalidIdentity || identityProblem) return [];
    if (!proposed.sizeId && /^\d+$/u.test(block.key)) {
      const inferred = { ...groupRow, key: prefix + 'سایز', value: block.key };
      const sizeId = resolve(plan.rows, inferred, (text) => {
        if (!sized || groupId === 'none')
          throw new Error('برای تطبیق شناسهٔ عددی، گروه سایز فعال را مشخص کنید.');
        return sizeValue(text, groupId, context);
      });
      if (!sizeId) return [];
      proposed.sizeId = sizeId;
      rowsByKey.set('sizeId', inferred);
    }
    if (!rowsByKey.size) return [];
    const matches = matchVariant(block, proposed, context.variants);
    if (matches.length > 1) {
      warning(plan.rows, groupRow, 'شناسه، SKU یا سایز به چند تنوع مختلف می‌رسند.');
      return [];
    }
    const current = matches[0];
    if (sized && !proposed.sizeId && (!current || current.sizeId === 'none')) {
      warning(plan.rows, groupRow, 'برای این تنوع، سایز معتبر در گروه انتخابی لازم است.');
      return [];
    }
    return [{ block, groupRow, current, proposed, rowsByKey }];
  });

  const collisions = new Set<number>();
  const targets = new Map<string, number>();
  for (const { block, current, proposed } of candidates) {
    const sku = (proposed.sku ?? current?.sku)?.trim().toLowerCase();
    const size = proposed.sizeId ?? current?.sizeId;
    for (const key of [
      current && `row:${current.id}`,
      sku && `sku:${sku}`,
      size && size !== 'none' && `size:${size}`,
    ]) {
      if (!key) continue;
      const previous = targets.get(key);
      if (previous !== undefined) {
        collisions.add(previous);
        collisions.add(block.line);
      }
      targets.set(key, block.line);
    }
  }
  const blank = context.variants.filter(isBlankVariant).map(({ id }) => id);
  for (const { block, groupRow, current, proposed, rowsByKey } of candidates) {
    if (collisions.has(block.line)) {
      warning(plan.rows, groupRow, 'چند بلوک به همان تنوع، SKU یا سایز می‌رسند.');
      continue;
    }
    if (!proposed.sku && !current?.sku)
      warning(plan.rows, groupRow, 'SKU خالی هنگام ثبت توسط سرور تخصیص داده می‌شود.', false);
    const changes: Partial<VariantFields> = {};
    for (const [key, row] of rowsByKey) {
      const value = proposed[key]!;
      const before = current?.[key] ?? '';
      const numeric =
        key === 'weightGrams' ||
        key === 'lengthMm' ||
        key === 'salePriceToman' ||
        key === 'compareAtPriceToman';
      if (
        diff(
          plan.rows,
          row,
          displayVariantValue(context, key, before),
          displayVariantValue(context, key, value),
          value === (numeric ? comparableNumber(before) : before.trim()),
        )
      ) {
        changes[key] = value;
      }
    }
    rejectInvalidPricePair(
      changes,
      {
        salePriceToman:
          current?.salePriceToman || plan.fields.salePriceToman || context.fields.salePriceToman,
        compareAtPriceToman:
          current?.compareAtPriceToman ||
          plan.fields.compareAtPriceToman ||
          context.fields.compareAtPriceToman,
      },
      rowsByKey,
      plan.rows,
    );
    if (Object.keys(changes).length)
      plan.variants.push({
        id: current?.id ?? blank.shift(),
        key: block.key,
        fields: changes,
      });
  }
}

export function previewProductPaste(input: string, context: PasteContext): ProductPastePlan {
  const parsed = parseProductPaste(input);
  const plan: ProductPastePlan = {
    rows: [],
    fields: {},
    seo: {},
    variants: [],
    attributes: [],
    optionalText: [],
    freeTextSlots: 0,
  };
  if (!parsed.ok) {
    plan.rows.push({ ...parsed.issue, status: 'invalid' });
    return plan;
  }
  plan.rows.push(...parsed.issues.map((issue): Diff => ({ ...issue, status: 'invalid' })));

  const product = readFields(
    [...parsed.product, ...(parsed.description ? [parsed.description] : [])],
    productFields,
    plan.rows,
  );
  const categories = context.data.categories.filter(({ active }) => active);
  const categoryRow = product.get('categories');
  if (categoryRow) {
    const ids = resolve(plan.rows, categoryRow, (text) =>
      text.split(/[,،;؛]/u).map((token) => lookup(token, categories).id),
    );
    if (ids) {
      const next = [...new Set([...context.categories, ...ids])];
      const addition = next.filter((id) => !context.categories.includes(id));
      const names = (ids: readonly string[]) =>
        ids.map((id) => referenceLabel(context.data.categories, id)).join('، ');
      plan.rows.push({
        line: categoryRow.line,
        label: categoryRow.key,
        status: addition.length ? 'add' : 'same',
        previous: names(context.categories),
        proposed: names(next),
      });
      if (addition.length) plan.categories = next;
    }
  }

  const primary = product.get('primaryCategoryId');
  if (primary) {
    const available = categories.filter(({ id }) =>
      (plan.categories ?? context.categories).includes(id),
    );
    const id = resolve(plan.rows, primary, (text) => lookup(text, available).id);
    if (
      id &&
      diff(
        plan.rows,
        primary,
        referenceLabel(available, context.primaryCategoryId),
        referenceLabel(available, id),
        id === context.primaryCategoryId,
      )
    )
      plan.primaryCategoryId = id;
  }

  const group = product.get('sizeGroupId');
  let groupFailed =
    !group &&
    parsed.product.some(
      ({ key, value }) => productFields.get(normalize(key)) === 'sizeGroupId' && value,
    );
  if (group) {
    if (context.mode === 'edit')
      warning(
        plan.rows,
        group,
        'گروه سایز محصول موجود از بخش تنوع و سایزبندی تغییر می‌کند.',
        false,
      );
    else {
      const choices = context.data.sizeGroups.filter(({ active }) => active);
      const id = resolve(plan.rows, group, (text) => {
        const { id } = lookup(text, choices);
        const allowed = new Set(
          context.data.sizes
            .filter((size) => size.groupId === id && size.active)
            .map((size) => size.id),
        );
        if (
          context.variants.some(
            (variant) => variant.sizeId !== 'none' && !allowed.has(variant.sizeId),
          )
        ) {
          throw new Error('این گروه با سایز تنوع‌های فعلی سازگار نیست.');
        }
        return id;
      });
      if (
        id &&
        diff(
          plan.rows,
          group,
          referenceLabel(choices, context.sizeGroupId),
          referenceLabel(choices, id),
          id === context.sizeGroupId && context.sizeMode === 'SIZED',
        )
      )
        plan.sizeGroupId = id;
      groupFailed = !id;
    }
  }

  for (const [key, row] of product) {
    if (key === 'categories' || key === 'primaryCategoryId' || key === 'sizeGroupId') continue;
    const value = resolve(plan.rows, row, (text) => productValue(key, text, context));
    if (value === undefined) continue;
    const before = context.fields[key];
    const same =
      key === 'salePriceToman' || key === 'compareAtPriceToman'
        ? value === comparableNumber(before)
        : value === before.trim();
    if (
      diff(
        plan.rows,
        row,
        displayProductValue(context, key, before),
        displayProductValue(context, key, value),
        same,
      )
    ) {
      plan.fields[key] = value;
    }
  }
  rejectInvalidPricePair(plan.fields, context.fields, product, plan.rows);
  for (const [key, row] of readFields(parsed.seo, seoFields, plan.rows, 'سئو · ')) {
    const value = resolve(plan.rows, row, (text) => checkLength(text, key === 'title' ? 200 : 500));
    if (
      value !== undefined &&
      diff(plan.rows, row, context.seo[key], value, value === context.seo[key].trim())
    )
      plan.seo[key] = value;
  }

  const attributeLines = [...parsed.attributes, ...parsed.gift];
  if (attributeLines.length > 100) {
    plan.rows.push({
      line: attributeLines[100].line,
      label: 'ویژگی‌ها و هدیه‌یاب',
      status: 'invalid',
      message: 'در هر بار حداکثر ۱۰۰ ویژگی قابل بررسی است.',
    });
  } else if (attributeLines.length && !context.attributesAvailable) {
    plan.rows.push({
      line: attributeLines[0].line,
      label: 'ویژگی‌ها و هدیه‌یاب',
      status: 'warning',
      message: 'تعریف ویژگی‌ها دریافت نشده است.',
    });
  } else if (attributeLines.length) {
    const { rows, freeTextSlots } = previewProductAttributeRows(
      attributeLines,
      context.attributeContext(plan.categories ?? context.categories),
    );
    plan.freeTextSlots = freeTextSlots;
    const displayLines = new Set(parsed.attributes.map(({ line }) => line));
    for (const row of rows) {
      const optionalText = row.status === 'unknown' && displayLines.has(row.line);
      const status =
        row.status === 'unknown' ? 'warning' : row.status === 'duplicate' ? 'invalid' : row.status;
      plan.rows.push({
        line: row.line,
        label: row.label ?? row.key,
        status,
        previous: row.previous,
        proposed: row.proposed ?? row.value,
        message:
          row.status === 'unknown' && !optionalText
            ? 'در تنظیمات یا تعریف‌های هدیه‌یاب معادل تأییدشده ندارد.'
            : row.message,
      });
      if (row.change && row.status !== 'unknown') plan.attributes.push(row);
      if (row.change && optionalText) plan.optionalText.push(row);
    }
  }
  previewVariants(parsed.variants, context, plan, groupFailed);
  plan.rows.sort((a, b) => a.line - b.line);
  return plan;
}
