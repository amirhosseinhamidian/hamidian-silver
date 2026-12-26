import PDFDocument from 'pdfkit';
import { Prisma } from '../../generated/prisma/client';
import { toOrderInvoice } from './order-invoice-data';
import { renderOrderInvoice } from './order-invoice';

const item = {
  productNameSnapshot: 'انگشتر نقره',
  variantNameSnapshot: null,
  sizeLabelSnapshot: '۵۴',
  quantity: 2,
  unitWeightGrams: new Prisma.Decimal('3.125'),
  lineTotalToman: 200_000,
  dedicatedStockRevision: 1,
  dedicatedAllocations: [
    {
      revision: 0,
      quantity: 2,
      weightGrams: new Prisma.Decimal('9.5'),
      lot: { purityPermille: 999 },
    },
  ],
};

const order = {
  orderNumber: 'HS-AB1234567890ABCD',
  socialCustomerName: 'خریدار آزمایشی',
  status: 'PENDING_PAYMENT',
  createdAt: new Date('2026-12-26T08:30:00Z'),
  grandTotalToman: 170_000,
  discountTotalToman: 20_000,
  shippingTotalToman: 0,
  shippingPricingModeSnapshot: 'COLLECT',
  taxTotalToman: 0,
  walletAppliedToman: 10_000,
  manualBalanceRequired: true,
  user: { firstName: 'مشتری', lastName: null, phone: '+989123456789' },
  shippingAddress: null,
  items: [item],
  payment: {
    amountToman: 170_000,
    paidAt: null,
    verifiedReceivedToman: 60_000,
    refundedAmountToman: 10_000,
    refundAllocatedToman: 10_000,
    attempts: [{ amountToman: 60_000, provider: 'card_to_card' }],
  },
} satisfies Parameters<typeof toOrderInvoice>[0];

describe('order invoice', () => {
  it('uses the stored price, verified receipt and allocated refund to show the current balance', () => {
    const invoice = toOrderInvoice(order);
    expect(invoice).toMatchObject({
      customerName: 'خریدار آزمایشی',
      totalToman: 170_000,
      receivedToman: 60_000,
      refundedToman: 10_000,
      balanceToman: 120_000,
      discountToman: 20_000,
      walletToman: 10_000,
      payOnDelivery: true,
      paymentMethod: 'کارت‌به‌کارت',
      items: [{ totalToman: 200_000, weightGrams: 6.25, purityPermille: null }],
    });
    expect(toOrderInvoice({ ...order, status: 'CANCELLED' }).balanceToman).toBe(0);
  });

  it('uses measured fineness only from allocations that cover the current item', () => {
    const measured = {
      revision: 1,
      quantity: 2,
      weightGrams: new Prisma.Decimal('6.5'),
      lot: { purityPermille: 950 },
    };
    const invoice = toOrderInvoice({
      ...order,
      items: [{ ...item, dedicatedAllocations: [...item.dedicatedAllocations, measured] }],
    });
    expect(invoice.items[0]).toMatchObject({ weightGrams: 6.5, purityPermille: 950 });
  });

  it('repeats the template across pages for orders whose items overflow a sheet', async () => {
    const invoice = toOrderInvoice({ ...order, items: Array(34).fill(item) });
    const data = (await renderOrderInvoice(invoice)).toString('latin1');
    expect(data.startsWith('%PDF-')).toBe(true);
    expect(data.match(/\/Type \/Page\b/g)).toHaveLength(3);
    expect(data.match(/\/Subtype \/Image\b/g)).toHaveLength(1);
  });

  it('draws amounts, dates and identifiers with Persian digits in reading order', async () => {
    const printText = jest.spyOn(PDFDocument.prototype, 'text');
    try {
      await renderOrderInvoice(toOrderInvoice(order));
      const printed = printText.mock.calls.map(([text]) => text).join('');
      for (const value of [
        '۱۷۰,۰۰۰',
        '۶.۲۵',
        '۱۴۰۵/۱۰/۵',
        '+۹۸۹۱۲۳۴۵۶۷۸۹',
        'HS-AB۱۲۳۴۵۶۷۸۹۰ABCD',
      ]) {
        expect(printed).toContain(value);
      }
    } finally {
      printText.mockRestore();
    }
  });
});
