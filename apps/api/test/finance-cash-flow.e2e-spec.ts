import { ValidationPipe, type INestApplication } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import type { NextFunction, Request, Response } from 'express';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import type { App } from 'supertest/types';
import { configureApiRouting } from '../src/app.setup';
import { PrismaService } from '../src/infrastructure/database/prisma.service';
import type { RequestWithAuth } from '../src/modules/authorization/authorization.types';
import { PermissionsGuard } from '../src/modules/authorization/permissions.guard';
import { FinanceAccountsService } from '../src/modules/finance/finance-accounts.service';
import { FinanceCashFlowController } from '../src/modules/finance/finance-cash-flow.controller';
import { FinanceCashFlowService } from '../src/modules/finance/finance-cash-flow.service';
import { FinanceDocumentsService } from '../src/modules/finance/finance-documents.service';
import { FinanceJournalService } from '../src/modules/finance/finance-journal.service';
import { FinanceManualMovementsService } from '../src/modules/finance/finance-manual-movements.service';
import { todayAccountingDay } from '../src/modules/finance/finance-movement';
import { PaymentAccountingService } from '../src/modules/payments/payment-accounting.service';
import { createIsolatedTestDatabase } from './support/isolated-test-database';

const base = '/api/v1/finance/cash-flow';
const permissions = {
  manager: [
    'finance.read',
    'finance.accounts.select',
    'finance.record',
    'finance.correct',
    'finance.void',
    'finance.approve',
    'finance.documents.read',
  ],
  recorder: ['finance.read', 'finance.accounts.select', 'finance.record'],
  reader: ['finance.read'],
  operations: ['orders.read'],
} as const;
const period = (day: string) => ({ from: day, to: day });

describe('financial cash flow and manual movements', () => {
  let db: PrismaService;
  let close: (() => Promise<void>) | undefined;
  let app: INestApplication<App> | undefined;
  let accounting: PaymentAccountingService;
  let actorId: string;
  let warehouseId: string;
  let bank: string;
  let vault: string;
  let gateway: string;

  const api = () => request(app!.getHttpServer());
  const get = (suffix = '', role = 'reader') =>
    api()
      .get(base + suffix)
      .set('x-test-role', role);
  const post = (body: object, role = 'manager') =>
    api()
      .post(base + '/manual')
      .set('x-test-role', role)
      .send(body);
  const patch = (id: string, body: object, role = 'manager') =>
    api().patch(`${base}/manual/${id}`).set('x-test-role', role).send(body);
  const voidMovement = (id: string, body: object, role = 'manager') =>
    api().post(`${base}/manual/${id}/void`).set('x-test-role', role).send(body);
  const move = (values: object = {}) => ({
    id: randomUUID(),
    kind: 'TRANSFER',
    fromAccountId: bank,
    toAccountId: vault,
    amountToman: '95000',
    paidDay: '2026-06-01',
    reason: 'Cash transfer',
    ...values,
  });

  async function attempt(
    provider: string,
    effectiveAt: Date,
    status: 'VERIFIED' | 'AWAITING_REVIEW' | 'CREATED' = 'VERIFIED',
  ) {
    const order = await db.order.create({
      data: {
        orderNumber: `TEST-${randomUUID().slice(0, 8)}`,
        userId: actorId,
        warehouseId,
        status: 'PENDING_PAYMENT',
        merchandiseTotalToman: 100000,
        grandTotalToman: 100000,
        createdAt: effectiveAt,
        reservationExpiresAt: new Date('2026-07-01'),
        payment: { create: { amountToman: 100000 } },
      },
      include: { payment: true },
    });
    const transaction = await db.paymentAttempt.create({
      data: {
        idempotencyKey: randomUUID(),
        paymentId: order.payment!.id,
        provider,
        amountToman: 100000,
        status,
        createdAt: effectiveAt,
        verifiedAt: status === 'VERIFIED' ? effectiveAt : null,
        ...(status === 'VERIFIED' ? { providerReference: randomUUID() } : {}),
        ...(status === 'VERIFIED' && provider !== 'card_to_card'
          ? {
              authority: randomUUID(),
              paymentUrl: 'https://payments.example.test/fixture',
            }
          : {}),
        ...(provider === 'card_to_card' && status !== 'CREATED'
          ? {
              receiptData: new Uint8Array([255, 216, 255, 217]),
              receiptSizeBytes: 4,
              receiptMimeType: 'image/jpeg',
              receiptOriginalName: 'fixture.jpg',
              receiptUploadedAt: effectiveAt,
              ...(status === 'VERIFIED'
                ? { receiptVerifiedByUserId: actorId, receiptVerifiedAt: effectiveAt }
                : {}),
            }
          : {}),
      },
    });
    return {
      attemptId: transaction.id,
      paymentId: order.payment!.id,
      orderId: order.id,
      orderNumber: order.orderNumber,
      amountToman: 100000,
      effectiveAt,
    };
  }

  beforeAll(async () => {
    ({ db, close } = await createIsolatedTestDatabase());
    actorId = (await db.user.create({ data: { phone: '+08000001013' } })).id;
    warehouseId = (
      await db.warehouse.create({ data: { name: 'Cash flow fixture', code: 'SOF033' } })
    ).id;
    const registered = await db.cardToCardAccount.create({
      data: {
        cardNumber: '1000000000000003',
        ibanNumber: '000000000000000000000003',
        bankName: 'Fixture',
        holderName: 'Fixture owner',
        isActive: true,
      },
    });
    bank = (await db.financeAccount.findUniqueOrThrow({ where: { bankId: registered.id } })).id;
    vault = (
      await db.financeAccount.create({
        data: { kind: 'CASH', label: 'Vault fixture', cashKey: 'sof033-vault' },
      })
    ).id;
    gateway = (await db.financeAccount.findUniqueOrThrow({ where: { gatewayCode: 'irandargah' } }))
      .id;
    await db.financeOpening.create({
      data: {
        id: 1,
        startDay: '2026-06-01',
        startAt: new Date('2026-05-31T20:30:00Z'),
        actorId,
        rows: [],
      },
    });
    const module = await Test.createTestingModule({
      controllers: [FinanceCashFlowController],
      providers: [
        FinanceCashFlowService,
        FinanceManualMovementsService,
        FinanceJournalService,
        FinanceDocumentsService,
        FinanceAccountsService,
        PaymentAccountingService,
        { provide: PrismaService, useValue: db },
      ],
    }).compile();
    accounting = module.get(PaymentAccountingService);
    app = module.createNestApplication();
    app.use((req: Request, _res: Response, next: NextFunction) => {
      const role = req.get('x-test-role') as keyof typeof permissions;
      if (permissions[role])
        (req as RequestWithAuth).auth = {
          userId: actorId,
          phone: '+08000001013',
          sessionId: randomUUID(),
          roleCodes: ['MANAGER'],
          permissionCodes: [...permissions[role]],
        };
      next();
    });
    configureApiRouting(app);
    app.useGlobalPipes(
      new ValidationPipe({
        transform: true,
        whitelist: true,
        forbidNonWhitelisted: true,
        transformOptions: { enableImplicitConversion: true },
      }),
    );
    app.useGlobalGuards(new PermissionsGuard(app.get(Reflector)));
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
    await close?.();
  });

  function sums(rows: { incomingToman: string; outgoingToman: string; reviewCount: number }[]) {
    return rows.reduce(
      (all, row) => ({
        incoming: all.incoming + BigInt(row.incomingToman),
        outgoing: all.outgoing + BigInt(row.outgoingToman),
        review: all.review + row.reviewCount,
      }),
      { incoming: 0n, outgoing: 0n, review: 0 },
    );
  }

  it('atomically posts one transfer, reports the two account perspectives without a total receipt, and corrects or voids with audit history', async () => {
    const first = move({ reference: 'AB۰۱-۱۱' });
    await Promise.all([post(first).expect(201), post(first).expect(201)]);
    await post(move({ reference: 'AB01-11' })).expect(409);
    const events = await db.financeJournalEvent.findMany({
      where: { evidenceRef: first.id },
      include: { postings: true },
    });
    expect(events).toHaveLength(1);
    expect(events[0].kind).toBe('INTERNAL_TRANSFER');
    expect(events[0].postings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          accountRef: `finance-account:${vault}`,
          side: 'DEBIT',
          amountToman: 95000n,
        }),
        expect.objectContaining({
          accountRef: `finance-account:${bank}`,
          side: 'CREDIT',
          amountToman: 95000n,
        }),
      ]),
    );
    for (const [account, expected] of [
      [undefined, [0n, 0n]],
      [bank, [0n, 95000n]],
      [vault, [95000n, 0n]],
    ] as const) {
      const result = await get('/report')
        .query({ ...period(first.paidDay), ...(account && { account }) })
        .expect(200);
      expect(sums(result.body)).toEqual({
        incoming: expected[0],
        outgoing: expected[1],
        review: 0,
      });
    }
    const updated = {
      id: randomUUID(),
      version: 1,
      paidDay: first.paidDay,
      amountToman: '96000',
      reason: 'Receipt corrected',
    };
    await patch(first.id, updated, 'recorder').expect(403);
    await Promise.all([patch(first.id, updated).expect(200), patch(first.id, updated).expect(200)]);
    const action = { id: randomUUID(), version: 2, reason: 'Voided by accountant' };
    await voidMovement(first.id, action).expect(201);
    await voidMovement(first.id, action).expect(201);
    await post(move({ reference: 'AB01-11' })).expect(409);
    await get('/report')
      .query({ ...period(first.paidDay), account: bank })
      .expect(200, []);
    const detail = await get(`/manual/${first.id}`).expect(200);
    expect(detail.body.revisions.map((row: { action: string }) => row.action)).toEqual([
      'VOID',
      'CORRECT',
      'CREATE',
    ]);
    expect(await db.financeJournalEvent.count({ where: { evidenceRef: first.id } })).toBe(4);
  });

  it('rejects backdating and inactive accounts, and requires explicit approval for matching movements', async () => {
    const today = todayAccountingDay();
    const similar = move({ paidDay: today, amountToman: '3500' });
    await post(move(), 'recorder').expect(403);
    await post(move({ paidDay: today, toAccountId: gateway })).expect(400);
    const inactive = await db.financeAccount.create({
      data: { kind: 'CASH', label: 'Inactive', cashKey: 'sof033-off', isActive: false },
    });
    await post(move({ paidDay: today, toAccountId: inactive.id })).expect(400);
    await post(similar, 'recorder').expect(201);
    await post(
      { ...similar, id: randomUUID(), similarityReason: 'Verified second movement' },
      'recorder',
    ).expect(409);
    const second = { ...similar, id: randomUUID(), similarityReason: 'Verified second movement' };
    await post(second).expect(201);
    const result = await get(`/manual/${second.id}`).expect(200);
    expect(result.body.revisions[0].similarityReason).toBe(second.similarityReason);
    await get('', 'operations').query(period(today)).expect(403);
    await post(move({ kind: 'CUSTOMER_RECEIPT' })).expect(400);
  });

  it('deduplicates the gateway settlement principal and fee while matching the account net to journal postings', async () => {
    const day = '2026-06-03';
    const receipt = await attempt('irandargah', new Date(day + 'T09:00:00Z'));
    await db.$transaction((tx) =>
      accounting.confirmGateway(tx, {
        ...receipt,
        provider: 'irandargah',
        reference: 'gateway-proof',
        feeToman: 1500,
        unallocated: false,
      }),
    );
    await accounting.recordSettlement(
      {
        provider: 'irandargah',
        reference: 'BATCH-SOF033',
        bankReference: 'BANK-GW-33',
        bankAccountId: bank,
        grossToman: '100000',
        netToman: '97500',
        feeToman: '2500',
        settledAt: day + 'T13:00:00.000Z',
        evidenceRef: 'Fixture statement',
        attemptIds: [receipt.attemptId],
      },
      actorId,
    );
    for (const [account, expected] of [
      [undefined, [100000n, 2500n]],
      [bank, [97500n, 0n]],
      [gateway, [100000n, 100000n]],
    ] as const) {
      const rows = await get('/report')
        .query({ ...period(day), ...(account && { account }) })
        .expect(200);
      expect(sums(rows.body)).toEqual({ incoming: expected[0], outgoing: expected[1], review: 0 });
      if (account) {
        const lines = await db.financeJournalPosting.findMany({
          where: {
            accountRef: `finance-account:${account}`,
            event: {
              effectiveAt: { gte: new Date(day + 'T00:00:00Z'), lt: new Date(day + 'T20:30:00Z') },
            },
          },
        });
        expect(
          lines.reduce(
            (total, line) => total + (line.side === 'DEBIT' ? line.amountToman : -line.amountToman),
            0n,
          ),
        ).toBe(expected[0] - expected[1]);
      }
    }
    const history = await get()
      .query({ ...period(day), search: receipt.orderNumber, method: 'GATEWAY' })
      .expect(200);
    expect(history.body.rows).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: receipt.attemptId,
          orderNumber: receipt.orderNumber,
          incomingToman: '100000',
        }),
      ]),
    );
    await post(move({ paidDay: day, reference: 'BANK-GW-33' })).expect(409);
  });

  it('shows actual source outflows and unresolved payments without inventing accounts or counting the review as cash', async () => {
    const day = '2026-06-04';
    const waiting = await attempt('card_to_card', new Date(day + 'T09:00:00Z'), 'AWAITING_REVIEW');
    const recovery = await attempt('irandargah', new Date(day + 'T09:05:00Z'), 'CREATED');
    const supplier = await db.supplier.create({ data: { code: 'SOF033', name: 'Supplier 33' } });
    await db.supplierTransfer.create({
      data: {
        id: randomUUID(),
        supplierId: supplier.id,
        paidDay: new Date(day),
        amountToman: 15000n,
      },
    });
    const plating = await db.platingExpense.create({
      data: { id: randomUUID(), paidDay: new Date(day), amountToman: 4000n },
    });
    await db.paymentRefund.create({
      data: {
        paymentId: waiting.paymentId,
        idempotencyKey: randomUUID(),
        amountToman: 5000,
        status: 'CONFIRMED',
        confirmedAt: new Date(day + 'T10:00:00Z'),
        externalReference: 'REFUND-SOF033',
        confirmedByUserId: actorId,
        createdAt: new Date(day + 'T09:00:00Z'),
      },
    });
    const report = await get('/report')
      .query({ ...period(day), account: 'unassigned' })
      .expect(200);
    expect(sums(report.body)).toEqual({ incoming: 0n, outgoing: 24000n, review: 2 });
    await get()
      .query({ ...period(day), status: 'REVIEW' })
      .expect(200)
      .expect(({ body }) => {
        expect(body.total).toBe(2);
        expect(body.rows).toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              id: waiting.attemptId,
              incomingToman: '0',
              status: 'REVIEW',
            }),
            expect.objectContaining({
              id: recovery.attemptId,
              source: 'RECOVERY',
              incomingToman: '0',
            }),
          ]),
        );
      });
    await get('/review-counts')
      .expect(200)
      .expect(({ body }) => expect(body).toMatchObject({ receipts: 1, recovery: 1 }));
    await get(`/documents/plating/${plating.id}`).expect(403);
    await get(`/documents/plating/${plating.id}`, 'manager').expect(200, []);
  });

  it('counts non-operating cash without creating sales or current expenses', async () => {
    const paidDay = '2026-06-06';
    const receipt = {
      id: randomUUID(),
      kind: 'NON_OPERATING_RECEIPT',
      toAccountId: vault,
      paidDay,
      amountToman: '70000',
      reason: 'Financing receipt',
    };
    const withdrawal = {
      id: randomUUID(),
      kind: 'OWNER_WITHDRAWAL',
      fromAccountId: vault,
      paidDay,
      amountToman: '20000',
      reason: 'Owner withdrawal',
    };
    await post(receipt).expect(201);
    await post(withdrawal).expect(201);
    const report = await get('/report').query(period(paidDay)).expect(200);
    expect(sums(report.body)).toEqual({ incoming: 70000n, outgoing: 20000n, review: 0 });
    const events = await db.financeJournalEvent.findMany({
      where: { evidenceRef: { in: [receipt.id, withdrawal.id] } },
      select: { kind: true, orderId: true },
    });
    expect(events).toEqual(
      expect.arrayContaining([
        { kind: 'NON_OPERATING_RECEIPT', orderId: null },
        { kind: 'OWNER_WITHDRAWAL', orderId: null },
      ]),
    );
    expect(events).toHaveLength(2);
  });

  it('reserves a manual bank reference against the existing real receipt path', async () => {
    const day = '2026-06-05';
    const r = await attempt('card_to_card', new Date(day + 'T09:00:00Z'));
    await post({
      id: randomUUID(),
      kind: 'NON_OPERATING_RECEIPT',
      toAccountId: bank,
      paidDay: day,
      amountToman: '120000',
      reason: 'Unrelated receipt',
      reference: 'BANK-REF-33',
    }).expect(201);
    await expect(
      db.$transaction((tx) =>
        accounting.confirmBank(tx, r, {
          accountId: bank,
          bankReference: 'BANK-REF-33',
          amountToman: 100000,
          receivedAt: r.effectiveAt.toISOString(),
        }),
      ),
    ).rejects.toThrow('این مرجع پرداخت قبلاً');
    expect(await db.paymentReceiptProof.count({ where: { attemptId: r.attemptId } })).toBe(0);
  });
});
