import { resolve } from 'node:path';
import PDFDocument from 'pdfkit';
import {
  pdfLines,
  pdfTextOptions,
  readPersianPdfBoldFont,
  readPersianPdfFont,
} from '../../common/persian-pdf';
import type { OrderStatus } from '../../generated/prisma/enums';
import { toAsciiDigits } from '../auth/phone-normalizer';

type InvoiceLine = {
  description: string;
  quantity: number;
  purityPermille: number | null;
  mixedFineness: boolean;
  weightGrams: number | null;
  equivalentWeight925: number | null;
  totalToman: number;
};

export type OrderInvoice = {
  orderNumber: string;
  customerName: string;
  phone: string;
  createdAt: Date;
  status: OrderStatus;
  items: InvoiceLine[];
  totalToman: number;
  shippingToman: number;
  payOnDelivery: boolean;
  taxToman?: number | null;
  discountToman?: number | null;
  walletToman?: number | null;
  receivedToman: number;
  refundedToman?: number | null;
  balanceToman: number;
  paymentMethods: string[];
};

const statusLabel: Record<OrderStatus, string> = {
  PENDING_PAYMENT: 'در انتظار تکمیل پرداخت',
  PAID: 'پرداخت‌شده',
  PROCESSING: 'در حال آماده‌سازی',
  SHIPPED: 'ارسال‌شده',
  DELIVERED: 'تحویل‌شده',
  CANCELLED: 'لغوشده',
  EXPIRED: 'منقضی‌شده',
};

const templateWidth = 1086;
const templateHeight = 1448;
const template = resolve(__dirname, '../../../assets/order-invoice-template.png');
const notRecorded = '—';
// Resolve bidirectional layout with Latin digits, then draw their Persian glyphs.
const money = new Intl.NumberFormat('fa-IR-u-nu-latn');
const grams = new Intl.NumberFormat('fa-IR-u-nu-latn', { maximumFractionDigits: 3 });
const iranDate = new Intl.DateTimeFormat('fa-IR-u-ca-persian-nu-latn', {
  dateStyle: 'short',
  timeZone: 'Asia/Tehran',
});
const iranTime = new Intl.DateTimeFormat('fa-IR-u-nu-latn', {
  timeStyle: 'short',
  timeZone: 'Asia/Tehran',
});

// Coordinates are in the pixels of the supplied 1086 × 1448 template.
const columns = [
  { left: 974, right: 1042 },
  { left: 562, right: 973 },
  { left: 476, right: 561 },
  { left: 352, right: 475 },
  { left: 242, right: 351 },
  { left: 47, right: 241 },
];
const firstItemY = 287;
const endOfItems = 1062;
const rowPadding = 9;
type Cell = { left: number; right: number; top: number; bottom: number };
type Segments = { text: string; width: number }[];

export async function renderOrderInvoice(invoice: OrderInvoice): Promise<Buffer> {
  const [regular, bold] = await Promise.all([readPersianPdfFont(), readPersianPdfBoldFont()]);
  const pdf = new PDFDocument({
    size: 'A4',
    margin: 0,
    lang: 'fa',
    autoFirstPage: false,
    info: { Title: `Invoice ${invoice.orderNumber}` },
  });
  const chunks: Buffer[] = [];
  const result = new Promise<Buffer>((resolve, reject) => {
    pdf.on('data', (chunk: Buffer) => chunks.push(chunk));
    pdf.on('end', () => resolve(Buffer.concat(chunks)));
    pdf.on('error', reject);
  });
  pdf.registerFont('invoice-regular', regular);
  pdf.registerFont('invoice-bold', bold);

  const persianDigits = (text: string) => text.replace(/\d/g, (digit) => '۰۱۲۳۴۵۶۷۸۹'[+digit]);

  function shape(text: string, width: number): Segments[] {
    // Shape Persian words together and place digits separately so PDFKit cannot reverse a number.
    return pdfLines(pdf, toAsciiDigits(text), width, (line) =>
      pdf.widthOfString(persianDigits(line), pdfTextOptions),
    ).map((runs) =>
      runs.flatMap(({ text }) =>
        (text.match(/[0-9]|[^0-9]+/gu) ?? []).map((part) => {
          const value = persianDigits(part);
          return { text: value, width: pdf.widthOfString(value, pdfTextOptions) };
        }),
      ),
    );
  }

  const lineWidth = (line: Segments) => line.reduce((total, { width }) => total + width, 0);
  const lineStep = (size: number) => size * 1.16;
  const opticalLineHeight = (size: number) => size * 1.2;
  const blockHeight = (count: number, size: number) =>
    count === 0 ? 0 : opticalLineHeight(size) + (count - 1) * lineStep(size);

  function draw(lines: Segments[], cell: Cell, align: 'right' | 'center', size: number) {
    // PDFKit measures the full font box. Keep its extra leading outside the optical line box.
    const top =
      cell.top +
      (cell.bottom - cell.top - pdf.currentLineHeight()) / 2 -
      ((lines.length - 1) * lineStep(size)) / 2;
    for (const [index, segments] of lines.entries()) {
      const width = lineWidth(segments);
      let x = align === 'center' ? (cell.left + cell.right - width) / 2 : cell.right;
      if (align === 'right') x -= width;
      for (const segment of segments) {
        pdf.text(segment.text, x, top + lineStep(size) * index, pdfTextOptions);
        x += segment.width;
      }
    }
  }

  function write(
    text: string | string[],
    cell: Cell,
    {
      align = 'right',
      size = 23,
      bold = false,
    }: { align?: 'right' | 'center'; size?: number; bold?: boolean } = {},
  ) {
    pdf.font(bold ? 'invoice-bold' : 'invoice-regular').fontSize(size);
    const paragraphs = typeof text === 'string' ? [text] : text;
    const width = cell.right - cell.left;
    const height = cell.bottom - cell.top;
    let lines = paragraphs.flatMap((paragraph) => shape(paragraph, width));
    while (
      size > 12 &&
      (blockHeight(lines.length, size) > height || lines.some((line) => lineWidth(line) > width))
    ) {
      pdf.fontSize(--size);
      lines = paragraphs.flatMap((paragraph) => shape(paragraph, width));
    }
    if (blockHeight(lines.length, size) > height) {
      const visibleLines = Math.max(
        1,
        1 + Math.floor((height - opticalLineHeight(size)) / lineStep(size)),
      );
      lines = lines.slice(0, visibleLines);
      const last = lines.length - 1;
      const ellipsis = shape('…', width)[0];
      lines[last] = [...ellipsis, ...lines[last]];
      while (lineWidth(lines[last]) > width && lines[last].length > ellipsis.length) {
        lines[last].splice(ellipsis.length, 1);
      }
    }
    draw(lines, cell, align, size);
  }

  function writeCentered(text: string | string[], cell: Cell, size = 21) {
    write(text, cell, { align: 'center', size });
  }

  let pageNumber = 0;
  let y = firstItemY;
  function startPage() {
    pdf.addPage();
    const scale = pdf.page.width / templateWidth;
    pdf
      .save()
      .translate(0, (pdf.page.height - templateHeight * scale) / 2)
      .scale(scale);
    pdf.image(template, 0, 0, { width: templateWidth });
    pdf.fillColor('#101010');
    write(
      invoice.customerName || notRecorded,
      { left: 610, right: 895, top: 109, bottom: 163 },
      { size: 24 },
    );
    write(invoice.phone, { left: 610, right: 895, top: 161, bottom: 190 });
    write(iranDate.format(invoice.createdAt), { left: 59, right: 247, top: 102, bottom: 139 });
    write(invoice.orderNumber, { left: 60, right: 310, top: 173, bottom: 198 }, { size: 19 });
    writeCentered(iranTime.format(invoice.createdAt), {
      left: 826,
      right: 970,
      top: 1068,
      bottom: 1123,
    });
    write(
      `صفحه ${money.format(++pageNumber)}  |  ${statusLabel[invoice.status]}`,
      { left: 615, right: 1031, top: 1283, bottom: 1315 },
      { size: 19 },
    );
    y = firstItemY;
  }

  startPage();
  for (const [index, item] of invoice.items.entries()) {
    const { left, right } = columns[1];
    const description = `${item.description}  |  تعداد ${money.format(item.quantity)}`;
    const purity = item.purityPermille;
    const weight = item.weightGrams;
    const weight925 = item.equivalentWeight925;
    pdf.font('invoice-regular').fontSize(22);
    const lines = shape(description, right - left - 22);
    const rowHeight = Math.max(49, blockHeight(lines.length, 22) + rowPadding * 2);
    if (y + rowHeight > endOfItems && y !== firstItemY) {
      pdf.restore();
      startPage();
      pdf.font('invoice-regular').fontSize(22);
    }
    const bottom = Math.min(endOfItems, y + rowHeight);
    const row = { top: y + rowPadding, bottom: bottom - rowPadding };
    if (y + rowHeight > endOfItems) {
      write(description, { left: left + 11, right: right - 11, ...row }, { size: 22 });
    } else {
      draw(lines, { left: left + 11, right: right - 11, ...row }, 'right', 22);
    }
    writeCentered(money.format(index + 1), { ...columns[0], ...row });
    [
      item.mixedFineness ? 'ترکیبی' : purity === null ? notRecorded : money.format(purity),
      weight925 === null ? notRecorded : grams.format(weight925),
      weight === null ? notRecorded : grams.format(weight),
      money.format(item.totalToman),
    ].forEach((value, i) => {
      const col = columns[i + 2];
      writeCentered(value, { left: col.left + 8, right: col.right - 8, ...row });
    });
    y = bottom;
    pdf
      .save()
      .strokeColor('#afafaf')
      .lineWidth(0.7)
      .moveTo(48, y)
      .lineTo(1042, y)
      .stroke()
      .restore();
  }

  if (!invoice.items.length) {
    write('قلم فعالی در این سفارش ثبت نشده است.', {
      left: 584,
      right: 954,
      top: y,
      bottom: y + 49,
    });
  }
  writeCentered(money.format(invoice.balanceToman), {
    left: 281,
    right: 556,
    top: 1068,
    bottom: 1123,
  });
  writeCentered(
    invoice.paymentMethods.length ? invoice.paymentMethods : notRecorded,
    {
      left: 305,
      right: 472,
      top: 1144,
      bottom: 1200,
    },
    19,
  );
  writeCentered(
    money.format(invoice.receivedToman),
    { left: 60, right: 276, top: 1145, bottom: 1197 },
    22,
  );
  writeCentered(
    money.format(invoice.balanceToman),
    { left: 60, right: 276, top: 1204, bottom: 1256 },
    22,
  );

  const toman = (amount: number) => money.format(amount) + ' تومان';
  const shipping = invoice.payOnDelivery ? 'پس‌کرایه' : toman(invoice.shippingToman);
  const financialFields = [
    { label: 'مالیات', amount: invoice.taxToman },
    { label: 'تخفیف', amount: invoice.discountToman },
    { label: 'اعتبار', amount: invoice.walletToman },
  ].flatMap(({ label, amount }) => (amount ? [`${label}  ${toman(amount)}`] : []));
  const summary = ['ارسال  ' + shipping, ...financialFields];
  const summaryCell = { left: 616, right: 1028, top: 1142, bottom: 1258 };
  const refund = invoice.refundedToman
    ? `بازپرداخت ثبت‌شده  ${toman(invoice.refundedToman)}`
    : null;
  const pairedRows = Math.ceil(summary.length / 2);
  const fieldRows = pairedRows + Number(Boolean(refund));
  const rowSize = 23;
  const totalSize = 40;
  const top =
    summaryCell.top + (summaryCell.bottom - summaryCell.top - totalSize - fieldRows * rowSize) / 2;
  write(
    `مبلغ نهایی  ${toman(invoice.totalToman)}`,
    { ...summaryCell, top, bottom: top + totalSize },
    { size: 26, bold: true },
  );
  const middle = (summaryCell.left + summaryCell.right) / 2;
  summary.forEach((value, index) => {
    const fieldTop = top + totalSize + Math.floor(index / 2) * rowSize;
    const second = index % 2 === 1;
    const unpaired = !second && index === summary.length - 1;
    write(
      value,
      {
        left: second || unpaired ? summaryCell.left : middle + 8,
        right: second ? middle - 8 : summaryCell.right,
        top: fieldTop,
        bottom: fieldTop + rowSize,
      },
      { size: 19 },
    );
  });
  if (refund) {
    const refundTop = top + totalSize + pairedRows * rowSize;
    write(refund, { ...summaryCell, top: refundTop, bottom: refundTop + rowSize }, { size: 19 });
  }

  pdf.restore().end();
  return result;
}
