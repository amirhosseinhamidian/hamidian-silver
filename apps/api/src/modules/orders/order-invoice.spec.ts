import PDFDocument from 'pdfkit';
import { Prisma } from '../../generated/prisma/client';
import { toOrderInvoice } from './order-invoice-data';
import { renderOrderInvoice } from './order-invoice';

const variant = {
  id: 'variant',
  productId: 'product',
  inventoryMode: 'OWN',
  bundleComponents: [],
} as const;

const item = {
  productNameSnapshot: 'انگشتر نقره',
  variantNameSnapshot: null,
  sizeLabelSnapshot: '۵۴',
  quantity: 2,
  unitWeightGrams: new Prisma.Decimal('3.125'),
  lineTotalToman: 200_000,
  stockSource: null,
  silverFinenessCaptured: false,
  silverFinenessPermilleSnapshot: null,
  variant: { ...variant, bundleComponents: [] },
  dedicatedStockRevision: 1,
  dedicatedAllocations: [
    {
      revision: 0,
      quantity: 2,
      weightGrams: new Prisma.Decimal('9.5'),
      lot: { purityPermille: 999, inventory: { variantId: variant.id } },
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

type FixtureItem = Parameters<typeof toOrderInvoice>[0]['items'][number];

function invoiceFor(line: Partial<FixtureItem>, fineness?: number) {
  return toOrderInvoice(
    { ...order, items: [{ ...item, ...line }] },
    fineness === undefined ? new Map() : new Map([[variant.productId, fineness]]),
  );
}

function allocation(
  quantity: number,
  weight: string,
  purity: number | null,
  variantId: string = variant.id,
) {
  return {
    revision: 1,
    quantity,
    weightGrams: new Prisma.Decimal(weight),
    lot: { purityPermille: purity, inventory: { variantId } },
  };
}

describe('order invoice', () => {
  it('uses the stored price, verified receipt and allocated refund to show the current balance', () => {
    const invoice = toOrderInvoice(order, new Map());
    expect(invoice).toMatchObject({
      customerName: 'خریدار آزمایشی',
      totalToman: 170_000,
      receivedToman: 60_000,
      refundedToman: 10_000,
      balanceToman: 120_000,
      discountToman: 20_000,
      walletToman: 10_000,
      payOnDelivery: true,
      paymentMethods: ['کارت‌به‌کارت'],
      items: [{ totalToman: 200_000, weightGrams: 6.25, purityPermille: null }],
    });
    expect(toOrderInvoice({ ...order, status: 'CANCELLED' }, new Map()).balanceToman).toBe(0);
  });

  it('labels distinct verified methods and keeps received cash and full refunds unchanged', () => {
    const invoice = toOrderInvoice(
      {
        ...order,
        payment: {
          ...order.payment,
          verifiedReceivedToman: null,
          refundedAmountToman: 170_000,
          attempts: [
            { provider: 'mellat', amountToman: 50_000 },
            { provider: ' ZARINPAL ', amountToman: 40_000 },
            { provider: 'card_to_card', amountToman: 60_000 },
            { provider: 'legacy', amountToman: 20_000 },
          ],
        },
      },
      new Map(),
    );
    expect(invoice.paymentMethods).toEqual([
      'پرداخت از طریق درگاه بانکی',
      'کارت‌به‌کارت',
      'روش پرداخت نامشخص',
    ]);
    expect(invoice.receivedToman).toBe(170_000);
    expect(invoice.refundedToman).toBe(170_000);
    expect(toOrderInvoice({ ...order, payment: null }, new Map()).paymentMethods).toEqual([]);
  });

  it.each([
    [{ taxToman: 0, discountToman: 0, walletToman: null, refundedToman: undefined }, []],
    [
      { taxToman: 40_000, discountToman: 80_000, walletToman: 20_000, refundedToman: 500_000 },
      ['مالیات', 'تخفیف', 'اعتبار', 'بازپرداخت ثبت‌شده'],
    ],
  ] as const)('prints only populated financial fields in the footer', async (amounts, labels) => {
    const printText = jest.spyOn(PDFDocument.prototype, 'text');
    try {
      await renderOrderInvoice({ ...toOrderInvoice(order, new Map()), ...amounts });
      const summary = printText.mock.calls
        .filter(([, x, y]) => Number(x) >= 616 && Number(y) > 1140 && Number(y) < 1260)
        .map(([text]) => text)
        .join('');
      expect(summary).toContain('مبلغ نهایی');
      expect(summary).toContain('پس‌کرایه');
      expect(summary).not.toContain('|');
      for (const label of ['مالیات', 'تخفیف', 'اعتبار', 'بازپرداخت ثبت‌شده']) {
        if (labels.some((included) => included === label)) expect(summary).toContain(label);
        else expect(summary).not.toContain(label);
      }
    } finally {
      printText.mockRestore();
    }
  });

  it('keeps every mixed method and large amounts inside their PDF cells', async () => {
    const printText = jest.spyOn(PDFDocument.prototype, 'text');
    try {
      await renderOrderInvoice({
        ...toOrderInvoice(order, new Map()),
        paymentMethods: ['پرداخت از طریق درگاه بانکی', 'کارت‌به‌کارت', 'روش پرداخت نامشخص'],
        totalToman: 2_147_483_647,
        receivedToman: 2_147_483_647,
        refundedToman: 2_147_483_647,
        taxToman: 2_147_483_647,
      });
      const account = printText.mock.calls
        .filter(
          ([, x, y]) => Number(x) >= 305 && Number(x) < 472 && Number(y) > 1140 && Number(y) < 1197,
        )
        .map(([text]) => text)
        .join(' ');
      for (const term of ['درگاه', 'بانکی', 'کارت‌به‌کارت', 'نامشخص'])
        expect(account).toContain(term);
      expect(printText.mock.calls.map(([text]) => text).join('')).toContain('۲,۱۴۷,۴۸۳,۶۴۷');
    } finally {
      printText.mockRestore();
    }
  });

  it.each([
    [925, 10],
    [999, 10.8],
    [950, 10.27027027027027],
    [900, 9.72972972972973],
  ])(
    'calculates the 925 equivalent for an old catalog line with fineness %i and quantity 2',
    (purity, expected) => {
      const [line] = invoiceFor({ unitWeightGrams: new Prisma.Decimal(5) }, purity).items;
      expect(line).toMatchObject({ weightGrams: 10, purityPermille: purity, mixedFineness: false });
      expect(line.equivalentWeight925).toBeCloseTo(expected, 12);
    },
  );

  it('preserves both a captured value and a captured unknown when the current catalog is different', () => {
    expect(
      invoiceFor({ silverFinenessCaptured: true, silverFinenessPermilleSnapshot: 925 }, 999)
        .items[0],
    ).toMatchObject({ purityPermille: 925, equivalentWeight925: 6.25 });
    expect(invoiceFor({ silverFinenessCaptured: true }, 999).items[0]).toMatchObject({
      purityPermille: null,
      equivalentWeight925: null,
    });
    expect(invoiceFor({ variant: null }, 999).items[0]).toMatchObject({
      weightGrams: 6.25,
      purityPermille: null,
      equivalentWeight925: null,
    });
  });

  it.each([null, new Prisma.Decimal(0), new Prisma.Decimal(-1)])(
    'keeps the equivalent unknown for missing or invalid ordered weight',
    (unitWeightGrams) => {
      expect(invoiceFor({ unitWeightGrams }, 925).items[0]).toMatchObject({
        weightGrams: null,
        purityPermille: 925,
        equivalentWeight925: null,
      });
    },
  );

  it('prefers measured fineness and total weight over both snapshot and catalog', () => {
    const line = invoiceFor(
      {
        stockSource: 'DEDICATED',
        silverFinenessCaptured: true,
        silverFinenessPermilleSnapshot: 925,
        dedicatedAllocations: [...item.dedicatedAllocations, allocation(2, '6.5', 950)],
      },
      999,
    ).items[0];
    expect(line).toMatchObject({ weightGrams: 6.5, purityPermille: 950 });
    expect(line.equivalentWeight925).toBeCloseTo((6.5 * 950) / 925, 12);
  });

  it('does not fill incomplete, missing or contradictory dedicated allocations from the catalog', () => {
    for (const dedicatedAllocations of [
      [],
      [allocation(1, '5', 925)],
      [allocation(2, '5', 925, 'wrong')],
    ]) {
      const [line] = invoiceFor(
        {
          stockSource: 'DEDICATED',
          silverFinenessCaptured: true,
          silverFinenessPermilleSnapshot: 925,
          dedicatedAllocations,
        },
        999,
      ).items;
      expect(line).toMatchObject({
        weightGrams: null,
        purityPermille: null,
        equivalentWeight925: null,
      });
    }
  });

  it('preserves the known dedicated weight when one part has unknown fineness', () => {
    expect(
      invoiceFor(
        {
          stockSource: 'DEDICATED',
          dedicatedAllocations: [allocation(1, '2', 925), allocation(1, '8', null)],
        },
        999,
      ).items[0],
    ).toMatchObject({
      weightGrams: 10,
      purityPermille: null,
      mixedFineness: false,
      equivalentWeight925: null,
    });
  });

  it('sums the weight of each known fineness and renders the 925 equivalent for a mixed line', async () => {
    const invoice = invoiceFor(
      {
        stockSource: 'DEDICATED',
        dedicatedAllocations: [allocation(1, '2', 925), allocation(1, '8', 999)],
      },
      950,
    );
    expect(invoice.items[0]).toMatchObject({
      purityPermille: null,
      mixedFineness: true,
      weightGrams: 10,
    });
    expect(invoice.items[0].equivalentWeight925).toBeCloseTo(10.64, 12);
    const printText = jest.spyOn(PDFDocument.prototype, 'text');
    try {
      expect((await renderOrderInvoice(invoice)).subarray(0, 5).toString()).toBe('%PDF-');
      expect(printText.mock.calls.map(([text]) => text).join('')).toContain('۱۰.۶۴');
    } finally {
      printText.mockRestore();
    }
  });

  it('checks component quantities per variant for a composite order line', () => {
    const bundleVariant = {
      ...variant,
      inventoryMode: 'COMPONENTS' as const,
      bundleComponents: [
        { componentVariantId: 'a', quantity: 1 },
        { componentVariantId: 'b', quantity: 2 },
      ],
    };
    const [complete] = invoiceFor({
      variant: bundleVariant,
      stockSource: 'DEDICATED',
      dedicatedAllocations: [allocation(2, '4', 925, 'a'), allocation(4, '8', 999, 'b')],
    }).items;
    expect(complete).toMatchObject({
      weightGrams: 12,
      mixedFineness: true,
      equivalentWeight925: 12.64,
    });
    expect(
      invoiceFor({
        variant: bundleVariant,
        stockSource: 'DEDICATED',
        dedicatedAllocations: [allocation(3, '4', 925, 'a'), allocation(3, '8', 999, 'b')],
      }).items[0],
    ).toMatchObject({ weightGrams: null, equivalentWeight925: null });
  });

  it('repeats the template across pages for orders whose items overflow a sheet', async () => {
    const invoice = toOrderInvoice({ ...order, items: Array(34).fill(item) }, new Map());
    const data = (await renderOrderInvoice(invoice)).toString('latin1');
    expect(data.startsWith('%PDF-')).toBe(true);
    expect(data.match(/\/Type \/Page\b/g)).toHaveLength(3);
    expect(data.match(/\/Subtype \/Image\b/g)).toHaveLength(1);
  });

  it('draws amounts, dates and identifiers with Persian digits in reading order', async () => {
    const printText = jest.spyOn(PDFDocument.prototype, 'text');
    try {
      await renderOrderInvoice(toOrderInvoice(order, new Map()));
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
