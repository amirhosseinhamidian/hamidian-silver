import {
  ATTRIBUTE_UNIT_LABELS,
  attributeValueFromText,
  attributeValueText,
  isGiftAttribute,
  type AttributeDefinition,
  type AttributeValue,
  type ProductTypedAttribute,
} from '@/lib/catalog/catalog-attribute-model';
import {
  MAX_PRODUCT_TEXT_ATTRIBUTES,
  normalizeProductAttributeKey as normalize,
  parseProductAttributesText,
  type ProductAttributeLine,
} from '@/lib/catalog/product-attributes';
import type { ProductGiftField } from '@/lib/catalog/product-gift-options';
import { formatAdminInteger, toPersianDigits } from '@/lib/presentation/formatters';

type TextAttribute = Readonly<{ id: string; key: string; value: string }>;
export type QuickAttributeVersion = Readonly<{ version: number; revision: number }>;

export type ProductAttributeContext = Readonly<{
  definitions: readonly AttributeDefinition[];
  applicable: readonly AttributeDefinition[];
  gifts: readonly ProductGiftField[];
  stored: ReadonlyMap<string, ProductTypedAttribute>;
  typedInputs: Readonly<Record<string, { text: string }>>;
  giftInputs: Readonly<Record<string, readonly string[]>>;
  appliedVersions: ReadonlyMap<string, QuickAttributeVersion>;
  textAttributes: readonly TextAttribute[];
}>;

type Change =
  | { kind: 'text'; id?: string }
  | (QuickAttributeVersion & {
      kind: 'typed' | 'gift';
      code: string;
      value: AttributeValue;
    });

export type ProductAttributePreviewRow = ProductAttributeLine & {
  label?: string;
  status: 'add' | 'replace' | 'same' | 'unknown' | 'invalid' | 'duplicate';
  message?: string;
  previous?: string;
  proposed?: string;
  change?: Change;
};

export type ProductAttributePreview =
  | { ok: false; message: string }
  | { ok: true; rows: readonly ProductAttributePreviewRow[]; freeTextSlots: number };

const separateFormFields = new Set(
  ['برند', 'brand', 'brandId', 'وزن', 'وزن تنوع', 'weight', 'weightGrams'].map(normalize),
);

function optionCodes(input: string, definition: AttributeDefinition): string[] {
  const tokens = definition.kind === 'SELECT' ? [input] : input.split(/[,،;؛]/u);
  const codes = tokens.map((token) => {
    const key = normalize(token);
    const explicitCode = definition.options.find(({ code }) => code === key);
    if (explicitCode) return explicitCode.code;
    const matches = definition.options.filter(({ label }) => normalize(label) === key);
    if (!key || matches.length > 1)
      throw new Error('نام گزینه خالی یا مبهم است. کد گزینه را وارد کنید.');
    if (matches.length === 0) throw new Error(`گزینهٔ «${token.trim()}» در تعریف فعلی وجود ندارد.`);
    return matches[0].code;
  });
  if (new Set(codes).size !== codes.length) throw new Error('یک گزینه بیش از یک بار وارد شده است.');
  return codes.sort();
}

function withoutUnit(input: string, unit: AttributeDefinition['unit']): string {
  if (unit === 'NONE') return input;
  const label = normalize(ATTRIBUTE_UNIT_LABELS[unit]);
  const suffix = [label, normalize(unit)].find((item) => input.endsWith(` ${item}`));
  return suffix ? input.slice(0, -suffix.length).trimEnd() : input;
}

function checkNumbers(value: AttributeValue, unit: AttributeDefinition['unit']): void {
  const { number, min, max } = value;
  const invalid = [number, min, max].some((amount) => {
    if (amount === undefined) return false;
    if (!Number.isFinite(amount) || Math.abs(amount) > 1_000_000) return true;
    if (unit === 'PER_MILLE') return !Number.isInteger(amount) || amount <= 0 || amount > 1000;
    if (unit === 'MILLIMETER') return amount <= 0 || amount > 100_000;
    return unit !== 'NONE' && amount < 0;
  });
  if (invalid || (min !== undefined && max !== undefined && min > max)) {
    throw new Error('عدد یا بازه از حدود مجاز تعریف خارج است.');
  }
}

function parseRegistryValue(input: string, definition: AttributeDefinition): AttributeValue {
  const text = normalize(input);
  const mapped = definition.legacyMappings.filter(
    ({ legacyValue }) => normalize(legacyValue) === text,
  );
  if (mapped.length > 1) throw new Error('برای این مقدار چند نگاشت در Registry وجود دارد.');
  let direct: AttributeValue;
  try {
    if (definition.kind === 'SELECT' || definition.kind === 'MULTI_SELECT') {
      const codes = optionCodes(input, definition);
      direct = definition.kind === 'SELECT' ? { optionCode: codes[0] } : { optionCodes: codes };
    } else {
      direct = attributeValueFromText(withoutUnit(text, definition.unit), definition);
      checkNumbers(direct, definition.unit);
    }
  } catch (error) {
    if (mapped.length === 1) return mapped[0].value;
    if (definition.kind === 'NUMBER' || definition.kind === 'RANGE') {
      if (/\p{L}|[%٪‰]/u.test(withoutUnit(text, definition.unit))) {
        throw new Error(
          `واحد نامعتبر است. واحد ثبت‌شده «${ATTRIBUTE_UNIT_LABELS[definition.unit]}» است.`,
        );
      }
    }
    throw error;
  }
  if (mapped.length === 1 && comparable(mapped[0].value) !== comparable(direct)) {
    throw new Error('مقدار مستقیم و نگاشت ثبت‌شده دو نتیجهٔ متفاوت دارند.');
  }
  return direct;
}

function comparable(value: AttributeValue | null): string {
  return value?.optionCodes ? [...value.optionCodes].sort().join('، ') : attributeValueText(value);
}

function showValue(value: AttributeValue, definition: AttributeDefinition): string {
  const label = (code: string) => {
    const option = definition.options.find((item) => item.code === code);
    if (!option) return code;
    const matchingLabel = normalize(option.label);
    const ambiguous = definition.options.some(
      (item) => item.code !== code && normalize(item.label) === matchingLabel,
    );
    return ambiguous ? `${option.label} (${code})` : option.label;
  };
  if (value.optionCodes) return value.optionCodes.map(label).join('، ');
  if (value.optionCode) return label(value.optionCode);
  const text = toPersianDigits(attributeValueText(value));
  return value.unit && value.unit !== 'NONE'
    ? `${text} ${ATTRIBUTE_UNIT_LABELS[value.unit]}`
    : text;
}

function typedRow(
  row: ProductAttributeLine,
  definition: AttributeDefinition,
  context: ProductAttributeContext,
): ProductAttributePreviewRow {
  const { code, label, version } = definition;
  const { gifts, stored, typedInputs, giftInputs } = context;
  const gift = gifts.find((item) => item.definition.code === code);
  const saved = stored.get(code);
  const input = typedInputs[code]?.text;
  const giftInput = gift ? giftInputs[code] : undefined;
  const revision = saved?.revision ?? 0;
  const applied = context.appliedVersions.get(code);
  const draftNeedsReview =
    applied && (applied.version !== version || applied.revision !== revision);
  let previousValue = saved?.value ?? null;
  let previous = previousValue ? showValue(previousValue, saved?.definition ?? definition) : '';
  if (giftInput) {
    previousValue =
      definition.kind === 'SELECT' ? { optionCode: giftInput[0] } : { optionCodes: [...giftInput] };
    previous = showValue(previousValue, definition);
  } else if (input !== undefined) {
    try {
      previousValue = input.trim() ? attributeValueFromText(input, definition) : null;
      previous = previousValue ? showValue(previousValue, definition) : '';
    } catch {
      previousValue = null;
      previous = input.trim();
    }
  }
  const usesOldDefinition =
    input === undefined && !giftInput && previousValue && saved?.definitionVersion !== version;
  if (usesOldDefinition)
    previous += ` (نسخهٔ ${formatAdminInteger(saved?.definitionVersion ?? 0)})`;

  try {
    const value = parseRegistryValue(row.value, definition);
    if (gift) {
      const allowed = new Set(gift.choices.map(({ code: choice }) => choice));
      const codes = value.optionCodes ?? (value.optionCode ? [value.optionCode] : []);
      if (codes.some((choice) => !allowed.has(choice))) {
        throw new Error('یکی از گزینه‌ها غیرفعال است یا برای دستهٔ محصول در دسترس نیست.');
      }
    }
    const proposed = showValue(value, definition);
    if (
      !usesOldDefinition &&
      !draftNeedsReview &&
      comparable(previousValue) === comparable(value)
    ) {
      return { ...row, label, status: 'same', previous, proposed };
    }
    return {
      ...row,
      label,
      status: previous ? 'replace' : 'add',
      previous,
      proposed,
      message: draftNeedsReview
        ? `تعریف یا دادهٔ ثبت‌شده تغییر کرده است. مقدار ثبت‌شدهٔ فعلی «${saved?.value ? showValue(saved.value, saved.definition) : 'خالی'}» است.`
        : undefined,
      change: {
        kind: gift ? 'gift' : 'typed',
        code,
        version,
        revision,
        value,
      },
    };
  } catch (error) {
    return {
      ...row,
      label,
      status: 'invalid',
      message: error instanceof Error ? error.message : 'مقدار ویژگی معتبر نیست.',
    };
  }
}

export function previewProductAttributes(
  input: string,
  context: ProductAttributeContext,
): ProductAttributePreview {
  const parsed = parseProductAttributesText(input);
  return parsed.ok ? previewProductAttributeRows(parsed.rows, context) : parsed;
}

export function previewProductAttributeRows(
  lines: readonly ProductAttributeLine[],
  context: ProductAttributeContext,
): Extract<ProductAttributePreview, { ok: true }> {
  const applicable = new Set(context.applicable.map(({ code }) => code));
  const ownerByKey = new Map<string, AttributeDefinition[]>();
  for (const definition of context.definitions) {
    const keys = new Set(
      [definition.code, definition.label, ...(definition.legacyTextKeys ?? [])].map(normalize),
    );
    for (const key of keys) {
      const matches = ownerByKey.get(key) ?? [];
      matches.push(definition);
      ownerByKey.set(key, matches);
    }
  }

  const candidates = lines.map((row) => {
    const key = normalize(row.key);
    const known = ownerByKey.get(key) ?? [];
    const explicit = known.find(({ code }) => code === key);
    const inScope = (explicit ? [explicit] : known).filter(({ code }) => applicable.has(code));
    const owner = inScope.length === 1 ? inScope[0] : undefined;
    return { row, key, known, inScope, owner };
  });
  const linesByTarget = new Map<string, number[]>();
  for (const { row, key, owner } of candidates) {
    const target = owner ? `typed:${owner.code}` : `text:${key}`;
    const lines = linesByTarget.get(target) ?? [];
    if (key) lines.push(row.line);
    linesByTarget.set(target, lines);
  }

  const rows = candidates.map(({ row, key, known, inScope, owner }): ProductAttributePreviewRow => {
    const related = linesByTarget.get(owner ? `typed:${owner.code}` : `text:${key}`) ?? [];
    if (related.length > 1) {
      const others = related
        .filter((line) => line !== row.line)
        .map(formatAdminInteger)
        .join('، ');
      return { ...row, status: 'duplicate', message: `این ویژگی در سطر «${others}» نیز آمده است.` };
    }
    if (row.error) return { ...row, status: 'invalid', message: row.error };
    if (separateFormFields.has(key) || (owner && owner.source !== 'MANUAL')) {
      return {
        ...row,
        status: 'invalid',
        message: 'این مقدار از فیلد اصلی محصول یا تنوع خوانده می‌شود.',
      };
    }
    if (inScope.length > 1) {
      return {
        ...row,
        status: 'invalid',
        message: 'این نام به چند تعریف می‌رسد. کد دقیق ویژگی را وارد کنید.',
      };
    }
    if (owner) {
      if (
        isGiftAttribute(owner.code) &&
        !context.gifts.some(({ definition }) => definition.code === owner.code)
      ) {
        return { ...row, status: 'invalid', message: 'گزینه‌های هدیه‌یاب در دسترس نیستند.' };
      }
      return typedRow(row, owner, context);
    }
    if (known.length) {
      return { ...row, status: 'invalid', message: 'تعریف این ویژگی برای دستهٔ فعلی فعال نیست.' };
    }

    const existing = context.textAttributes.filter((item) => normalize(item.key) === key);
    if (existing.length > 1) {
      return {
        ...row,
        status: 'duplicate',
        message: 'در فرم بیش از یک ویژگی متنی با این کلید وجود دارد.',
      };
    }
    const [current] = existing;
    if (current?.value.trim() === row.value) {
      return { ...row, status: 'same', previous: current.value, proposed: row.value };
    }
    if (current) {
      return {
        ...row,
        status: current.value.trim() ? 'replace' : 'add',
        previous: current.value,
        proposed: row.value,
        change: { kind: 'text', id: current.id },
      };
    }
    return {
      ...row,
      status: 'unknown',
      message: 'این ویژگی فیلد ساختاریافته ندارد. می‌توانید آن را به مشخصات متنی اضافه کنید.',
      proposed: row.value,
      change: { kind: 'text' },
    };
  });

  return {
    ok: true,
    rows,
    freeTextSlots:
      MAX_PRODUCT_TEXT_ATTRIBUTES -
      context.textAttributes.filter(({ key, value }) => key.trim() || value.trim()).length,
  };
}
