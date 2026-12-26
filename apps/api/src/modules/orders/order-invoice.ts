import { resolve } from 'node:path';
import PDFDocument from 'pdfkit';
import { pdfLines, pdfTextOptions, readPersianPdfFont } from '../../common/persian-pdf';
import type { OrderStatus } from '../../generated/prisma/enums';
import { toAsciiDigits } from '../auth/phone-normalizer';

type InvoiceLine = {
  description: string;
  quantity: number;
  purityPermille: number | null;
  weightGrams: number | null;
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
  taxToman: number;
  discountToman: number;
  walletToman: number;
  receivedToman: number;
  refundedToman: number;
  balanceToman: number;
  paymentMethod: string;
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
const firstItemY = 296;
const endOfItems = 1057;
const lineStep = 27;

export async function renderOrderInvoice(invoice: OrderInvoice): Promise<Buffer> {
  const font = await readPersianPdfFont();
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
  pdf.font(font);

  function write(text: string, right: number, y: number, width: number, size = 23, maxLines = 1) {
    text = toAsciiDigits(text);
    pdf.fontSize(size);
    let lines = pdfLines(pdf, text, width);
    while (lines.length > maxLines && size > 15) {
      pdf.fontSize(--size);
      lines = pdfLines(pdf, text, width);
    }
    while (lines.length > maxLines && text.length > 0) {
      text = text.slice(0, -1);
      lines = pdfLines(pdf, `${text.trimEnd()}…`, width);
    }
    lines.forEach((runs, i) => writeRuns(runs, right, y + lineStep * i));
  }

  function writeRuns(runs: ReturnType<typeof pdfLines>[number], right: number, y: number) {
    // Shape Persian words together and place digits separately so PDFKit cannot reverse a number.
    const segments = runs.flatMap(({ text }) =>
      (text.match(/[0-9]|[^0-9]+/gu) ?? []).map((part) =>
        /^[0-9]$/.test(part) ? '۰۱۲۳۴۵۶۷۸۹'[Number(part)] : part,
      ),
    );
    const measured = segments.map((text) => ({
      text,
      width: pdf.widthOfString(text, pdfTextOptions),
    }));
    let x = right - measured.reduce((width, segment) => width + segment.width, 0);
    for (const { text, width } of measured) {
      pdf.text(text, x, y, pdfTextOptions);
      x += width;
    }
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
    write(invoice.customerName || notRecorded, 895, 110, 266, 24, 2);
    write(invoice.phone, 886, 161, 222);
    write(iranDate.format(invoice.createdAt), 243, 107, 180);
    write(invoice.orderNumber, 310, 170, 239, 19);
    write(iranTime.format(invoice.createdAt), 960, 1077, 180);
    write(
      `صفحه ${money.format(++pageNumber)}  |  ${statusLabel[invoice.status]}`,
      1042,
      1286,
      425,
      19,
    );
    y = firstItemY;
  }

  startPage();
  for (const [index, item] of invoice.items.entries()) {
    const { left, right } = columns[1];
    const description = `${toAsciiDigits(item.description)}  |  تعداد ${money.format(item.quantity)}`;
    const purity = item.purityPermille;
    const weight = item.weightGrams;
    const weight925 = purity === null || weight === null ? null : (weight * purity) / 925;
    pdf.fontSize(22);
    const lines = pdfLines(pdf, description, right - left - 22);
    const rowHeight = Math.max(49, lines.length * lineStep + 16);
    if (y + rowHeight > endOfItems) {
      pdf.restore();
      startPage();
      pdf.fontSize(22);
    }
    write(
      money.format(index + 1),
      columns[0].right - 10,
      y,
      columns[0].right - columns[0].left - 20,
    );
    pdf.fontSize(22);
    lines.forEach((runs, line) => writeRuns(runs, right - 11, y + lineStep * line));
    [
      purity === null ? notRecorded : money.format(purity),
      weight925 === null ? notRecorded : grams.format(weight925),
      weight === null ? notRecorded : grams.format(weight),
      money.format(item.totalToman),
    ].forEach((value, i) => {
      const col = columns[i + 2];
      write(value, col.right - 10, y, col.right - col.left - 20, 21);
    });
    y += rowHeight;
    pdf
      .save()
      .strokeColor('#afafaf')
      .lineWidth(0.7)
      .moveTo(48, y - 5)
      .lineTo(1042, y - 5)
      .stroke()
      .restore();
  }

  if (!invoice.items.length) write('قلم فعالی در این سفارش ثبت نشده است.', 954, y, 370);
  write(money.format(invoice.balanceToman), 545, 1076, 254);
  write(invoice.paymentMethod, 465, 1159, 155, 19);
  write(money.format(invoice.receivedToman), 270, 1158, 205, 22);
  write(money.format(invoice.balanceToman), 270, 1218, 205, 22);

  const shipping = invoice.payOnDelivery ? 'پس‌کرایه' : money.format(invoice.shippingToman);
  const summary = [
    `مبلغ نهایی  ${money.format(invoice.totalToman)} تومان`,
    `ارسال  ${shipping}   |   مالیات  ${money.format(invoice.taxToman)}`,
    `تخفیف  ${money.format(invoice.discountToman)}   |   اعتبار  ${money.format(invoice.walletToman)}`,
    `بازپرداخت ثبت‌شده  ${money.format(invoice.refundedToman)}`,
  ];
  summary.forEach((line, i) => write(line, 1028, 1146 + i * 27, 412, 20));

  pdf.restore().end();
  return result;
}
