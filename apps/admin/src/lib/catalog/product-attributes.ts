import { normalizeAttributeAlias } from '@/lib/catalog/catalog-attribute-model';
import { toAsciiDigits } from '@/lib/presentation/formatters';

export const MAX_PRODUCT_TEXT_ATTRIBUTES = 30;

const MAX_QUICK_INPUT_LENGTH = 24_000;
const MAX_QUICK_INPUT_ROWS = 100;

export type ProductAttributeLine = Readonly<{
  line: number;
  key: string;
  value: string;
  error?: string;
}>;

export type ProductAttributeParseResult =
  | Readonly<{ ok: true; rows: readonly ProductAttributeLine[] }>
  | Readonly<{ ok: false; message: string }>;

export function normalizeProductAttributeKey(value: string): string {
  return toAsciiDigits(normalizeAttributeAlias(value));
}

export function productTextLines(input: string): string[] {
  return input.split(/\r\n|[\r\n\u2028\u2029]/u);
}

export function parseProductAttributeLine(raw: string, line: number): ProductAttributeLine {
  const text = raw.trim();
  const separator = text.search(/[:：]/u);
  const key = (separator < 0 ? text : text.slice(0, separator)).trim().replace(/\s+/gu, ' ');
  const value = separator < 0 ? '' : text.slice(separator + 1).trim();
  let error: string | undefined;
  if (separator < 0 || !key) error = 'سطر باید با قالب «کلید: مقدار» نوشته شود.';
  else if (!value) error = 'مقدار خالی است. مقدار فعلی حفظ می‌شود.';
  else if (key.length > 100 || value.length > 500) {
    error = 'حداکثر ۱۰۰ نویسه برای کلید و ۵۰۰ نویسه برای مقدار مجاز است.';
  }
  return { line, key, value, error };
}

export function parseProductAttributesText(input: string): ProductAttributeParseResult {
  if (input.length > MAX_QUICK_INPUT_LENGTH) {
    return { ok: false, message: 'متن ورود سریع حداکثر ۲۴ هزار نویسه می‌پذیرد.' };
  }

  const rows: ProductAttributeLine[] = [];
  for (const [index, raw] of productTextLines(input).entries()) {
    const text = raw.trim();
    if (!text) continue;
    if (rows.length === MAX_QUICK_INPUT_ROWS) {
      return { ok: false, message: 'در هر بار حداکثر ۱۰۰ سطر قابل بررسی است.' };
    }
    rows.push(parseProductAttributeLine(text, index + 1));
  }

  return rows.length
    ? { ok: true, rows }
    : { ok: false, message: 'حداقل یک ویژگی با قالب «کلید: مقدار» وارد کنید.' };
}
