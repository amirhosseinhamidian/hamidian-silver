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

export const PRODUCT_PASTE_AI_PROMPT = `اطلاعات خام محصول نقره‌ای را که در پیام بعدی می‌فرستم به متن قابل ورود در پنل گالری حمیدیان تبدیل کن. اگر هنوز اطلاعات محصول را نداده‌ام، فقط از من بخواه آن را بفرستم.

وقتی اطلاعات را دریافت کردی، فقط متن سادهٔ آمادهٔ کپی را بده. اولین سطر باید دقیقاً PF/1 باشد. از Markdown، شماره‌گذاری، جدول، حصار کد و توضیح بیرون از قالب استفاده نکن. هر فیلد را در یک سطر به شکل «کلید: مقدار» بنویس. سطرهای خالی بین بخش‌ها مجازند. بخش یا فیلد بی‌داده را حذف کن. قیمت، موجودی، SKU، عیار، وزن، اندازه، برند، کشور و ویژگی‌های فنی را حدس نزن. از دادهٔ صریح من برای نوشتن متن معرفی استفاده کن و ادعای تازه اضافه نکن.

فقط عنوان بخش‌ها و کلیدهای زیر را به کار ببر:

[محصول]
کلیدهای مجاز: نوع کالا، نام، اسلاگ، توضیح کوتاه، قیمت پیش‌فرض، قیمت قبل از تخفیف پیش‌فرض، برند، کشور سازنده، آبکاری پیش‌فرض، دسته‌ها، دستهٔ اصلی، گروه سایز.
برای زیورآلات، نوع کالا را «زیورآلات» بنویس. اگر محصول گردنبند است، در نام از «گردنبند» به‌جای «گردنی» استفاده کن. اسلاگ انگلیسی با حروف کوچک، عدد و خط تیره از نام بساز. توضیح کوتاه حداکثر ۷ واژه باشد. قیمت را به عدد صحیح تومان بنویس. نام دسته، برند، کشور، آبکاری و گروه سایز باید عین نام معتبر داده‌شده باشد. چند دسته را با «،» جدا کن و دستهٔ اصلی را از همان‌ها انتخاب کن.

[توضیح کامل]
مستقیم متن فارسی ساده را در حداکثر ۱۰ سطر بنویس. برای این بخش کلید جداگانه ننویس.

[ویژگی‌ها]
هر مشخصه یک سطر «کلید: مقدار» است. اگر عیار معلوم است بنویس «عیار نقره: 925» با عدد واقعی. نام و گزینهٔ تعریف‌های انتخابی را همان‌طور که در پنل ثبت شده‌اند بنویس. مشخصات آزاد مثل جنس یا نحوه نگهداری می‌توانند سطر جدا داشته باشند. حداکثر ۳۰ مشخصهٔ متنی بنویس. برند، وزن و سایز را اینجا تکرار نکن.

[هدیه‌یاب]
کلیدهای مجاز: گیرنده هدیه، مناسبت هدیه، سبک هدیه. فقط گزینه‌های معتبر داده‌شده یا گزینه‌های صریح و قابل تطبیق را وارد کن. چند گزینه را با «،» جدا کن. نمونهٔ نام گزینه‌ها: مادر، دوست، تولد، مینیمال و ساده. اگر موردی مشخص نیست، آن کلید را حذف کن.

[تنوع variant-1]
برای هر تنوع موجود یک بخش مستقل با شناسهٔ یکتا مانند [تنوع variant-1] و [تنوع variant-2] بساز. کلیدهای مجاز: SKU، نام تنوع، سایز، وزن، طول، قیمت فروش، قیمت قبل از تخفیف، موجودی اولیه. برای محصول بی‌سایز از شناسهٔ تماماً عددی استفاده نکن، چون فرم آن را سایز می‌خواند. اگر محصول سایزبندی دارد، گروه سایز و سایز واقعی هر تنوع را هم با نام معتبر پنل وارد کن. وزن به گرم و با نقطهٔ اعشار و حداکثر سه رقم اعشار، طول به میلی‌متر و قیمت عدد صحیح تومان باشد. موجودی اولیه را فقط با عدد صریح و غیرمنفی، از جمله صفر، بنویس. قیمت اختصاصی را تنها اگر داده شده وارد کن.

[سئو]
کلیدهای مجاز: عنوان، توضیح. عنوان و توضیح فارسی را از مشخصات واقعی محصول بنویس و نام گالری را به عنوان اضافه نکن.

تصویر، وضعیت انتشار، پیوند Canonical و اطلاعاتی را که قالب برایشان کلید ندارد به خروجی اضافه نکن. خروجی باید با PF/1 آغاز شود و آمادهٔ چسباندن در «ورود یکجای اطلاعات محصول» باشد.`;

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
