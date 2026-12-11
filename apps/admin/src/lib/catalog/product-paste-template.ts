import {
  normalizeProductAttributeKey as normalize,
  parseProductAttributeLine,
  productTextLines,
  type ProductAttributeLine,
} from './product-attributes';
import { formatAdminInteger } from '@/lib/presentation/formatters';

export const PRODUCT_PASTE_EXAMPLE = `PF/1
[محصول]
نوع کالا: زیورآلات
نام: انگشتر نقره آذر
اسلاگ: azar-silver-ring
توضیح کوتاه: انگشتر نقره با نگین سفید
قیمت پیش‌فرض: 1800000 تومان
دسته‌ها: انگشتر
گروه سایز: RING

[توضیح کامل]
انگشتر نقره آذر با یک نگین سفید طراحی شده است.
برای نگهداری، آن را دور از رطوبت قرار دهید.

[ویژگی‌ها]
عیار نقره: 925

[هدیه‌یاب]
گیرنده هدیه: مادر، دوست
مناسبت هدیه: تولد
سبک هدیه: مینیمال و ساده

[تنوع 52]
SKU: AZAR-52
وزن: 3.800
طول: 24
موجودی اولیه: 0

[تنوع 54]
SKU: AZAR-54
وزن: 4.050
قیمت فروش: 1950000

[سئو]
عنوان: انگشتر نقره آذر
توضیح: مشخصات و سایزبندی انگشتر نقره آذر را ببینید.`;

const sections = new Map(
  [
    ['محصول', 'product'],
    ['توضیح کامل', 'description'],
    ['ویژگی‌ها', 'attributes'],
    ['هدیه‌یاب', 'gift'],
    ['سئو', 'seo'],
  ].map(([label, key]) => [normalize(label), key as SingletonSection]),
);

type SingletonSection = 'product' | 'description' | 'attributes' | 'gift' | 'seo';
type SectionBody = { line: number; label: string; raw: { line: number; text: string }[] };
type PasteSection = SectionBody & ({ kind: SingletonSection } | { kind: 'variant'; key: string });

export type ProductPasteIssue = { line: number; label: string; message: string };

export type ParsedProductPaste =
  | { ok: false; issue: ProductPasteIssue }
  | {
      ok: true;
      product: readonly ProductAttributeLine[];
      description?: ProductAttributeLine;
      attributes: readonly ProductAttributeLine[];
      gift: readonly ProductAttributeLine[];
      seo: readonly ProductAttributeLine[];
      variants: readonly { key: string; line: number; fields: readonly ProductAttributeLine[] }[];
      issues: readonly ProductPasteIssue[];
    };

export function parseProductPaste(input: string): ParsedProductPaste {
  const fail = (line: number, label: string, message: string): ParsedProductPaste => ({
    ok: false,
    issue: { line, label, message },
  });
  if (input.length > 32_000) return fail(1, 'متن محصول', 'حداکثر ۳۲ هزار نویسه قابل بررسی است.');
  const lines = productTextLines(input);
  const header = lines.findIndex((line) => line.trim());
  if (header < 0 || lines[header].trim() !== 'PF/1') {
    return fail(header < 0 ? 1 : header + 1, 'نسخهٔ قالب', 'سطر آغاز باید PF/1 باشد.');
  }

  const issues: ProductPasteIssue[] = [];
  const found: PasteSection[] = [];
  let section: PasteSection | undefined;
  let unknownSection = false;
  for (const [index, raw] of lines.entries()) {
    if (index <= header) continue;
    const line = index + 1;
    const text = raw.trim();
    const label = /^\[([^\[\]]+)\]$/u.exec(text)?.[1];
    if (label !== undefined) {
      const normalized = normalize(label);
      const kind = sections.get(normalized);
      const key = /^تنوع ([a-z0-9]+(?:-[a-z0-9]+)*)$/u.exec(normalized)?.[1];
      section = kind
        ? { kind, label, line, raw: [] }
        : key && key.length <= 64
          ? { kind: 'variant', key, label, line, raw: [] }
          : undefined;
      unknownSection = !section;
      if (section) found.push(section);
      else issues.push({ line, label, message: 'بخش یا شناسهٔ تنوع شناخته‌شده نیست.' });
    } else if (section) {
      section.raw.push({ line, text: raw });
    } else if (text && !unknownSection) {
      issues.push({ line, label: text.slice(0, 100), message: 'این سطر باید داخل یک بخش باشد.' });
    }
  }

  const sectionId = (item: PasteSection) =>
    item.kind === 'variant' ? `variant:${item.key}` : item.kind;
  const byId = new Map<string, number[]>();
  for (const item of found) {
    const id = sectionId(item);
    const matches = byId.get(id) ?? [];
    matches.push(item.line);
    byId.set(id, matches);
  }
  const valid = found.filter((item) => {
    const matches = byId.get(sectionId(item)) ?? [];
    if (matches.length <= 1) return true;
    const others = matches
      .filter((line) => line !== item.line)
      .map(formatAdminInteger)
      .join('، ');
    issues.push({
      line: item.line,
      label: item.label,
      message: `این بخش یا شناسه در سطر «${others}» نیز آمده است.`,
    });
    return false;
  });

  function fields(item: PasteSection | undefined) {
    return (item?.raw ?? [])
      .filter(({ text }) => text.trim())
      .map(({ text, line }) => parseProductAttributeLine(text, line));
  }
  const descriptionSection = valid.find(({ kind }) => kind === 'description');
  const descriptionText = descriptionSection?.raw
    .map(({ text }) => text)
    .join('\n')
    .trim();
  return {
    ok: true,
    product: fields(valid.find(({ kind }) => kind === 'product')),
    description: descriptionSection
      ? { line: descriptionSection.line, key: 'توضیح کامل', value: descriptionText ?? '' }
      : undefined,
    attributes: fields(valid.find(({ kind }) => kind === 'attributes')),
    gift: fields(valid.find(({ kind }) => kind === 'gift')),
    seo: fields(valid.find(({ kind }) => kind === 'seo')),
    variants: valid.flatMap((item) =>
      item.kind === 'variant' ? [{ key: item.key, line: item.line, fields: fields(item) }] : [],
    ),
    issues,
  };
}
