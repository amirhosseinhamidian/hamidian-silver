import { ValidationPipe, type INestApplication } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import type { NextFunction, Request, Response } from 'express';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import type { App } from 'supertest/types';
import { configureApiRouting } from '../src/app.setup';
import type { RequestWithAuth } from '../src/modules/authorization/authorization.types';
import { PermissionsGuard } from '../src/modules/authorization/permissions.guard';
import { FinanceAccountsController } from '../src/modules/finance/finance-accounts.controller';
import { FinanceAccountsService } from '../src/modules/finance/finance-accounts.service';
import { FinanceDocumentsController } from '../src/modules/finance/finance-documents.controller';
import { FinanceDocumentsService } from '../src/modules/finance/finance-documents.service';
import { FinanceJournalService } from '../src/modules/finance/finance-journal.service';
import { PrismaService } from '../src/infrastructure/database/prisma.service';
import { CardToCardAccountsService } from '../src/modules/payments/card-to-card-accounts.service';
import { createIsolatedTestDatabase } from './support/isolated-test-database';

describe('shared financial accounts and documents', () => {
  let db: PrismaService;
  let close: (() => Promise<void>) | undefined;
  let app: INestApplication<App> | undefined;
  let actorId: string;
  const accounts = '/api/v1/finance/accounts';
  const eventPath = '/api/v1/finance/journal';
  const api = () => request(app!.getHttpServer());
  const bank = {
    kind: 'BANK',
    bankName: 'Sample bank',
    holderName: 'Sample owner',
    accountNumber: '100001',
  };
  const authorities = {
    sales: ['finance.accounts.select'],
    manager: [
      'finance.read',
      'finance.accounts.select',
      'finance.accounts.manage',
      'finance.documents.read',
      'finance.documents.write',
    ],
    reader: ['finance.read', 'finance.documents.read'],
    operations: ['orders.read'],
  } as const;

  beforeAll(async () => {
    ({ db, close } = await createIsolatedTestDatabase());
    actorId = (await db.user.create({ data: { phone: '+000000000011' } })).id;
    const module = await Test.createTestingModule({
      controllers: [FinanceAccountsController, FinanceDocumentsController],
      providers: [
        FinanceAccountsService,
        FinanceDocumentsService,
        { provide: PrismaService, useValue: db },
      ],
    }).compile();
    app = module.createNestApplication();
    app.use((req: Request, _res: Response, next: NextFunction) => {
      const role = req.get('x-test-role') as keyof typeof authorities;
      if (authorities[role]) {
        (req as RequestWithAuth).auth = {
          userId: actorId,
          sessionId: randomUUID(),
          phone: '+000000000011',
          roleCodes: ['ADMIN'],
          permissionCodes: [...authorities[role]],
        };
      }
      next();
    });
    configureApiRouting(app);
    app.useGlobalPipes(
      new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true }),
    );
    app.useGlobalGuards(new PermissionsGuard(app.get(Reflector)));
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
    await close?.();
  });

  it('creates an account-only bank, masks identifiers and rejects normalized duplicates', async () => {
    await api()
      .post(accounts)
      .set('x-test-role', 'manager')
      .send({ ...bank, bankName: '' })
      .expect(400);
    const created = await api().post(accounts).set('x-test-role', 'manager').send(bank).expect(201);
    expect(created.body).toMatchObject({
      kind: 'BANK',
      accountLastFour: '0001',
      balanceToman: null,
    });
    expect(JSON.stringify(created.body)).not.toContain('100001');
    await api()
      .post(accounts)
      .set('x-test-role', 'manager')
      .send({ ...bank, bankName: ' SAMPLE BANK ', accountNumber: '۱۰۰۰۰۱' })
      .expect(409);
  });

  it('shares the existing card ID and separates checkout selection from financial activation', async () => {
    const card = await db.cardToCardAccount.create({
      data: {
        cardNumber: '1000000000000001',
        ibanNumber: '000000000000000000000000',
        holderName: 'Fixture',
        bankName: 'Bank fixture',
        isActive: true,
      },
    });
    const first = await api()
      .get(accounts + '/options')
      .set('x-test-role', 'sales')
      .expect(200);
    expect(first.body).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: card.id, kind: 'BANK' })]),
    );
    await api()
      .patch(accounts + '/' + card.id)
      .set('x-test-role', 'manager')
      .send({ isActive: false })
      .expect(200);
    expect(await db.cardToCardAccount.findUnique({ where: { id: card.id } })).toMatchObject({
      isActive: true,
    });
    const options = await api()
      .get(accounts + '/options')
      .set('x-test-role', 'sales')
      .expect(200);
    expect(options.body).not.toEqual(
      expect.arrayContaining([expect.objectContaining({ id: card.id })]),
    );
    await new CardToCardAccountsService(db).deleteAccount(card.id);
    expect(await db.cardToCardAccount.findUnique({ where: { id: card.id } })).toMatchObject({
      isActive: false,
    });
    const directory = await api().get(accounts).set('x-test-role', 'reader').expect(200);
    expect(directory.body).toContainEqual(
      expect.objectContaining({ id: card.id, isArchived: true, isActive: false }),
    );
  });

  it('keeps new finance-only cards out of the existing checkout settings', async () => {
    await api()
      .post(accounts)
      .set('x-test-role', 'manager')
      .send({
        kind: 'BANK',
        bankName: 'Private bank',
        holderName: 'Fixture owner',
        cardNumber: '1000000000000002',
      })
      .expect(201);
    const legacy = new CardToCardAccountsService(db);
    expect(await legacy.listAccounts()).not.toContainEqual(
      expect.objectContaining({ cardNumber: '1000000000000002' }),
    );
  });

  it('allows one default per purpose and clears the reference when the account is deactivated', async () => {
    const created = await api()
      .post(accounts)
      .set('x-test-role', 'manager')
      .send({ kind: 'CASH', label: 'Fixture cash desk' })
      .expect(201);
    const id = created.body.id;
    await api()
      .put(accounts + '/defaults/PAYOUT')
      .set('x-test-role', 'manager')
      .send({ accountId: id })
      .expect(200);
    await api()
      .put(accounts + '/defaults/SOCIAL_RECEIPT')
      .set('x-test-role', 'manager')
      .send({ accountId: id })
      .expect(400);
    await api()
      .patch(accounts + '/' + id)
      .set('x-test-role', 'manager')
      .send({ isActive: false })
      .expect(200);
    expect(await db.financeAccountDefault.findUnique({ where: { purpose: 'PAYOUT' } })).toBeNull();
    await api()
      .put(accounts + '/defaults/PAYOUT')
      .set('x-test-role', 'manager')
      .send({ accountId: id })
      .expect(409);
  });

  it('cannot leave an inactive account as the default after a concurrent update', async () => {
    const created = await api()
      .post(accounts)
      .set('x-test-role', 'manager')
      .send({ kind: 'CASH', label: 'Concurrent cash desk' })
      .expect(201);
    const id = created.body.id;
    const [setDefault, deactivate] = await Promise.all([
      api()
        .put(accounts + '/defaults/REFUND')
        .set('x-test-role', 'manager')
        .send({ accountId: id }),
      api()
        .patch(accounts + '/' + id)
        .set('x-test-role', 'manager')
        .send({ isActive: false }),
    ]);
    expect([200, 409]).toContain(setDefault.status);
    expect(deactivate.status).toBe(200);
    expect(await db.financeAccountDefault.findUnique({ where: { purpose: 'REFUND' } })).toBeNull();
  });

  it('keeps account selection, financial read and management permissions independent', async () => {
    await api()
      .get(accounts + '/options')
      .set('x-test-role', 'sales')
      .expect(200);
    await api().get(accounts).set('x-test-role', 'sales').expect(403);
    await api().get(accounts).set('x-test-role', 'operations').expect(403);
    await api().get(accounts).set('x-test-role', 'reader').expect(200);
    await api().post(accounts).set('x-test-role', 'reader').send(bank).expect(403);
  });

  it('validates multiple private documents and restricts downloads to their parent and permission', async () => {
    const journal = new FinanceJournalService();
    const event = await db.$transaction((tx) =>
      journal.post(tx, {
        sourceNamespace: 'fixture',
        sourceId: randomUUID(),
        kind: 'OPERATING_EXPENSE',
        effectiveAt: new Date(),
        postings: [
          { accountRef: 'expense', amountToman: 10n, side: 'DEBIT' },
          { accountRef: 'cash', amountToman: 10n, side: 'CREDIT' },
        ],
      }),
    );
    const path = eventPath + '/' + event.id + '/documents';
    const png = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a7ZsAAAAASUVORK5CYII=',
      'base64',
    );
    const pdf = Buffer.from('%PDF-1.4\n%%EOF\n');
    await api()
      .post(path)
      .set('x-test-role', 'manager')
      .attach('files', png, { filename: 'valid.png', contentType: 'image/png' })
      .attach('files', Buffer.from('bad'), { filename: 'bad.pdf', contentType: 'application/pdf' })
      .expect(400);
    expect(await db.financeDocument.count({ where: { eventId: event.id } })).toBe(0);
    const created = await api()
      .post(path)
      .set('x-test-role', 'manager')
      .attach('files', png, { filename: 'valid.png', contentType: 'image/png' })
      .attach('files', pdf, { filename: 'invoice.pdf', contentType: 'application/pdf' })
      .expect(201);
    expect(created.body.documents).toHaveLength(2);
    const retried = await api()
      .post(path)
      .set('x-test-role', 'manager')
      .attach('files', png, { filename: 'renamed.png', contentType: 'image/png' })
      .expect(201);
    expect(retried.body.documents).toHaveLength(1);
    expect(created.body.documents).toContainEqual(retried.body.documents[0]);
    expect(await db.financeDocument.count({ where: { eventId: event.id } })).toBe(2);
    const pngDocument = created.body.documents.find(
      (item: { mimeType: string }) => item.mimeType === 'image/png',
    );
    const url = path + '/' + pngDocument.id;
    await api().get(url).set('x-test-role', 'operations').expect(403);
    await api()
      .get(eventPath + '/' + randomUUID() + '/documents/' + pngDocument.id)
      .set('x-test-role', 'reader')
      .expect(404);
    const file = await api().get(url).set('x-test-role', 'reader').expect(200);
    expect(file.headers['cache-control']).toMatch(/no-store/);
    expect(file.headers['content-disposition']).toMatch(/^attachment;/);
    expect(file.body).toEqual(png);
    await api().post(path).set('x-test-role', 'reader').attach('files', png, 'x.png').expect(403);
  });
});
