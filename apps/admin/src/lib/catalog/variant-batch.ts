import { formatAdminInteger, toAsciiDigits, toPersianDigits } from '@/lib/presentation/formatters';

export const variantNumericFields = [
  { key: 'weightGrams', label: 'وزن به گرم', unit: 'گرم' },
  { key: 'lengthMm', label: 'طول به میلی‌متر', unit: 'میلی‌متر' },
  { key: 'salePriceToman', label: 'قیمت فروش به تومان', unit: 'تومان' },
  { key: 'compareAtPriceToman', label: 'قیمت قبل از تخفیف به تومان', unit: 'تومان' },
] as const;

export type VariantNumericKey = (typeof variantNumericFields)[number]['key'];
export type VariantNumericText = Partial<Record<VariantNumericKey, string>>;
export type VariantNumericValues = Partial<Record<VariantNumericKey, number>>;
export type VariantNumericErrors = Partial<Record<VariantNumericKey, string>>;

const maxToman = 2_147_483_647;

export function parseVariantNumbers(input: VariantNumericText) {
  const values: VariantNumericValues = {};
  const errors: VariantNumericErrors = {};
  for (const { key } of variantNumericFields) {
    const raw = toAsciiDigits(input[key]?.trim() ?? '');
    if (!raw) continue;
    if (key === 'weightGrams') {
      const decimal = raw.replace('٫', '.');
      if (/^\d+(?:\.\d{1,3})?$/u.test(decimal) && Number(decimal) <= 9_999_999.999) {
        values[key] = Number(decimal);
      } else {
        errors[key] = 'وزن به گرم، نامنفی و با حداکثر سه رقم اعشار باشد.';
      }
      continue;
    }
    const length = key === 'lengthMm';
    const plain = length ? raw : raw.replaceAll('٬', ',');
    const valid = length ? /^\d+$/u.test(plain) : /^(?:\d+|\d{1,3}(?:,\d{3})+)$/u.test(plain);
    const number = Number(plain.replaceAll(',', ''));
    if (valid && number >= (length ? 1 : 0) && number <= (length ? 100_000 : maxToman)) {
      values[key] = number;
    } else {
      errors[key] = length
        ? 'طول باید عدد صحیح از ۱ تا ۱۰۰٬۰۰۰ میلی‌متر باشد.'
        : 'قیمت باید مبلغ صحیح و نامنفی به تومان باشد.';
    }
  }
  return { values, errors };
}

export function variantPriceError(
  variant: VariantNumericText,
  defaults: Pick<VariantNumericText, 'salePriceToman' | 'compareAtPriceToman'>,
) {
  const own = parseVariantNumbers(variant).values;
  const inherited = parseVariantNumbers(defaults).values;
  const sale = own.salePriceToman ?? inherited.salePriceToman;
  const compare = own.compareAtPriceToman ?? inherited.compareAtPriceToman;
  if (sale === undefined) return 'قیمت فروش تنوع یا قیمت پیش‌فرض محصول را وارد کنید.';
  if (compare !== undefined && compare <= sale) {
    return 'قیمت قبل از تخفیف باید بیشتر از قیمت فروش باشد.';
  }
  return '';
}

export function displayVariantNumber(key: VariantNumericKey, value: string) {
  if (!value) return 'ثبت‌نشده';
  const unit = variantNumericFields.find((field) => field.key === key)?.unit;
  const number = parseVariantNumbers({ [key]: value }).values[key];
  if (number === undefined) return toPersianDigits(value);
  return `${key === 'weightGrams' ? toPersianDigits(number) : formatAdminInteger(number)} ${unit}`;
}

export function unusedVariantSizes<T extends { id: string; groupId: string; active: boolean }>(
  sizes: readonly T[],
  groupId: string,
  rows: readonly { sizeId: string }[],
): T[] {
  const used = new Set(rows.map(({ sizeId }) => sizeId));
  return sizes.filter((size) => size.active && size.groupId === groupId && !used.has(size.id));
}
