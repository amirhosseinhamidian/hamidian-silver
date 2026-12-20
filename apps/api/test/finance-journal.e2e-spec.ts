import { BadRequestException, ConflictException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { PrismaService } from '../src/infrastructure/database/prisma.service';
import { FinanceJournalService } from '../src/modules/finance/finance-journal.service';
import { createIsolatedTestDatabase } from './support/isolated-test-database';

describe('finance journal', () => {
  let db: PrismaService;
  let close: (() => Promise<void>) | undefined;
  const journal = new FinanceJournalService();
  const effectiveAt = new Date('2026-01-03T08:30:00Z');
  const paidAt = new Date('2026-01-02T10:00:00Z');
  const actorId = randomUUID();

  beforeAll(async () => {
    ({ db, close } = await createIsolatedTestDatabase());
  });

  afterAll(async () => {
    await close?.();
  });

  function receipt() {
    return {
      sourceNamespace: 'payment-attempt',
      sourceId: randomUUID(),
      kind: 'CUSTOMER_RECEIPT' as const,
      effectiveAt,
      paidAt,
      actorId,
      postings: [
        { accountRef: 'bank', side: 'DEBIT' as const, amountToman: 10_000n },
        { accountRef: 'customer-deposit', side: 'CREDIT' as const, amountToman: 10_000n },
      ],
    };
  }

  it('stores the exact balance and each of the three dates', async () => {
    const input = {
      ...receipt(),
      postings: [
        { accountRef: 'bank', side: 'DEBIT' as const, amountToman: 9_007_199_254_740_994n },
        {
          accountRef: 'customer-deposit',
          side: 'CREDIT' as const,
          amountToman: 9_007_199_254_740_993n,
        },
        { accountRef: 'customer-overpayment', side: 'CREDIT' as const, amountToman: 1n },
      ],
    };
    const before = Date.now();
    const event = await db.$transaction((tx) => journal.post(tx, input));
    const after = Date.now();

    expect(event).toMatchObject({
      sourceNamespace: 'payment-attempt',
      sourceId: input.sourceId,
      totalToman: 9_007_199_254_740_994n,
      actorId,
      effectiveAt,
      paidAt,
    });
    expect(+event.recordedAt).toBeGreaterThanOrEqual(before - 1000);
    expect(+event.recordedAt).toBeLessThanOrEqual(after + 1000);
    expect(event.postings).toEqual(
      expect.arrayContaining(input.postings.map((line) => expect.objectContaining(line))),
    );
    expect(event.postings).toHaveLength(3);
  });

  it.each([9_999n, 0n, -10_000n, 9_223_372_036_854_775_808n])(
    'rejects an invalid or unbalanced receipt with credit %s',
    async (credit) => {
      const input = receipt();
      input.postings[1].amountToman = credit;

      await expect(db.$transaction((tx) => journal.post(tx, input))).rejects.toBeInstanceOf(
        BadRequestException,
      );
      expect(await db.financeJournalEvent.count({ where: { sourceId: input.sourceId } })).toBe(0);
    },
  );

  it('returns the original record when parallel requests represent the same event', async () => {
    const input = receipt();
    const requests = await Promise.all([
      db.$transaction((tx) => journal.post(tx, input)),
      db.$transaction((tx) =>
        journal.post(tx, { ...input, postings: [...input.postings].reverse() }),
      ),
      db.$transaction((tx) => journal.post(tx, input)),
    ]);

    expect(new Set(requests.map(({ id }) => id)).size).toBe(1);
    expect(await db.financeJournalEvent.count({ where: { sourceId: input.sourceId } })).toBe(1);
    expect(await db.financeJournalPosting.count({ where: { eventId: requests[0].id } })).toBe(2);
  });

  it('rejects a conflicting replay of the same economic identity', async () => {
    const input = receipt();
    await db.$transaction((tx) => journal.post(tx, input));

    await expect(
      db.$transaction((tx) =>
        journal.post(tx, {
          ...input,
          eventVersion: 2,
          postings: input.postings.map((line) => ({ ...line, amountToman: 20_000n })),
        }),
      ),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(await db.financeJournalEvent.count({ where: { sourceId: input.sourceId } })).toBe(1);
  });

  it('records an internal transfer and an owner withdrawal with distinct event kinds', async () => {
    const input = receipt();
    const transfer = await db.$transaction((tx) =>
      journal.post(tx, { ...input, kind: 'INTERNAL_TRANSFER' }),
    );
    const draw = await db.$transaction((tx) =>
      journal.post(tx, { ...input, kind: 'OWNER_WITHDRAWAL' }),
    );

    expect(transfer.kind).toBe('INTERNAL_TRANSFER');
    expect(draw.kind).toBe('OWNER_WITHDRAWAL');
    expect(transfer.id).not.toBe(draw.id);
  });

  it('reverses the sides exactly once and preserves the original postings', async () => {
    const input = receipt();
    const original = await db.$transaction((tx) => journal.post(tx, input));
    const reversal = {
      sourceNamespace: 'finance-correction',
      sourceId: randomUUID(),
      effectiveAt: new Date('2026-01-04T08:30:00Z'),
      reason: 'Correct the receipt allocation',
      actorId,
    };

    const results = await Promise.allSettled([
      db.$transaction((tx) => journal.reverse(tx, original.id, reversal)),
      db.$transaction((tx) =>
        journal.reverse(tx, original.id, { ...reversal, sourceId: randomUUID() }),
      ),
    ]);
    const applied = results.find((result) => result.status === 'fulfilled');
    const refused = results.find((result) => result.status === 'rejected');
    expect(refused?.status === 'rejected' && refused.reason).toBeInstanceOf(ConflictException);
    if (!applied || applied.status !== 'fulfilled') throw new Error('Expected one reversal');

    expect(applied.value).toMatchObject({
      reversalOfId: original.id,
      kind: original.kind,
      totalToman: 10_000n,
      reason: reversal.reason,
    });
    expect(applied.value.postings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ accountRef: 'bank', side: 'CREDIT', amountToman: 10_000n }),
        expect.objectContaining({
          accountRef: 'customer-deposit',
          side: 'DEBIT',
          amountToman: 10_000n,
        }),
      ]),
    );
    const winningRequest = { ...reversal, sourceId: applied.value.sourceId };
    const replay = await db.$transaction((tx) => journal.reverse(tx, original.id, winningRequest));
    expect(replay.id).toBe(applied.value.id);
    expect(
      await db.financeJournalEvent.findUnique({
        where: { id: original.id },
        include: { postings: { orderBy: { position: 'asc' } } },
      }),
    ).toEqual(original);
  });

  it('rolls back the journal together with the caller transaction and allows a retry', async () => {
    const input = receipt();
    await expect(
      db.$transaction(async (tx) => {
        await journal.post(tx, input);
        throw new Error('caller failed');
      }),
    ).rejects.toThrow('caller failed');

    expect(await db.financeJournalEvent.count({ where: { sourceId: input.sourceId } })).toBe(0);
    const retried = await db.$transaction((tx) => journal.post(tx, input));
    expect(retried.postings).toHaveLength(2);
  });

  it('rejects direct mutations and late additions to a balanced entry', async () => {
    const event = await db.$transaction((tx) => journal.post(tx, receipt()));
    await expect(
      db.financeJournalEvent.update({ where: { id: event.id }, data: { reason: 'edit' } }),
    ).rejects.toThrow(/append.only/i);
    await expect(
      db.financeJournalPosting.deleteMany({ where: { eventId: event.id } }),
    ).rejects.toThrow(/append.only/i);
    await expect(
      db.financeJournalPosting.create({
        data: {
          eventId: event.id,
          position: 2,
          side: 'DEBIT',
          accountRef: 'bank',
          amountToman: 1n,
        },
      }),
    ).rejects.toThrow(/position/i);
  });

  it('rejects a direct reversal with balanced but non-inverted postings', async () => {
    const original = await db.$transaction((tx) => journal.post(tx, receipt()));
    const sourceId = randomUUID();
    await expect(
      db.$transaction((tx) =>
        tx.financeJournalEvent.create({
          data: {
            sourceNamespace: 'finance-correction',
            sourceId,
            kind: original.kind,
            effectiveAt,
            postingCount: 2,
            totalToman: 10_000n,
            actorId,
            reason: 'Correct the receipt allocation',
            reversalOfId: original.id,
            postings: {
              create: [
                { position: 0, accountRef: 'bank', side: 'DEBIT', amountToman: 10_000n },
                {
                  position: 1,
                  accountRef: 'customer-deposit',
                  side: 'CREDIT',
                  amountToman: 10_000n,
                },
              ],
            },
          },
        }),
      ),
    ).rejects.toThrow(/invert the original/);

    expect(await db.financeJournalEvent.count({ where: { reversalOfId: original.id } })).toBe(0);
  });

  it('rejects a partial SQL write when the outer transaction commits', async () => {
    const sourceId = randomUUID();
    await expect(
      db.$transaction((tx) =>
        tx.financeJournalEvent.create({
          data: {
            sourceNamespace: 'finance-test',
            sourceId,
            kind: 'OPERATING_EXPENSE',
            effectiveAt,
            postingCount: 2,
            totalToman: 100n,
            postings: {
              create: { position: 0, side: 'DEBIT', accountRef: 'expense', amountToman: 100n },
            },
          },
        }),
      ),
    ).rejects.toThrow(/unbalanced/i);
    expect(await db.financeJournalEvent.count({ where: { sourceId } })).toBe(0);
  });
});
