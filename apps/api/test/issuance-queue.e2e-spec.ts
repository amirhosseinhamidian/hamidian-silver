import { randomUUID } from 'node:crypto';
import { IssuanceQueueService } from '../src/modules/wallet/issuance-queue.service';
import { WalletLedgerService } from '../src/modules/wallet/wallet-ledger.service';
import { createIsolatedTestDatabase } from './support/isolated-test-database';

it('reports saved purchase and referral jobs, honors issuance controls and keeps retry metadata private', async () => {
  const { db, close } = await createIsolatedTestDatabase();
  const queue = new IssuanceQueueService(db);
  const now = new Date();
  const before = new Date(+now - 60_000);
  const after = new Date(+now + 60_000);
  const orderCreatedAt = new Date(+before - 1_000);

  try {
    const buyer = await db.user.create({ data: { phone: '+989100000001' } });
    const referrer = await db.user.create({ data: { phone: '+989100000002' } });
    const warehouse = await db.warehouse.create({ data: { code: 'queue', name: 'Queue test' } });
    const createOrder = (orderNumber: string) =>
      db.order.create({
        data: {
          orderNumber,
          userId: buyer.id,
          warehouseId: warehouse.id,
          merchandiseTotalToman: 1_000,
          grandTotalToman: 1_000,
          createdAt: orderCreatedAt,
          reservationExpiresAt: after,
          paidAt: before,
          status: 'PAID',
        },
      });
    const dead = await createOrder('HS-QUEUE-FAIL');
    const due = await createOrder('HS-QUEUE-DUE');
    const pending = await createOrder('HS-QUEUE-FUTURE');
    const job = { userId: buyer.id, paidAt: before };
    await db.purchaseRewardJob.create({
      data: {
        ...job,
        orderId: dead.id,
        status: 'DEAD_LETTER',
        attempts: 8,
        nextAttemptAt: before,
        finishedAt: before,
        resultCode: 'internal-raw-error',
      },
    });
    await db.purchaseRewardJob.create({
      data: { ...job, orderId: due.id, nextAttemptAt: before },
    });
    await db.purchaseRewardJob.create({
      data: { ...job, orderId: pending.id, nextAttemptAt: after },
    });
    const attribution = await db.referralAttribution.create({
      data: {
        referredUserId: buyer.id,
        referrerUserId: referrer.id,
        policySnapshot: {},
        claimedAt: new Date(+before - 1_000),
        expiresAt: after,
        firstOrderId: due.id,
        firstPaidAt: before,
      },
    });
    await db.referralGrantJob.createMany({
      data: [
        {
          attributionId: attribution.id,
          recipient: 'REFERRER',
          resultCode: 'PROCESSING_ERROR',
          processedAt: before,
          attempts: 2,
          nextAttemptAt: after,
        },
        {
          attributionId: attribution.id,
          recipient: 'REFERRED',
          resultCode: 'DELIVERY_PENDING',
          processedAt: before,
        },
      ],
    });
    await db.growthCreditIssuanceControl.update({ where: { id: 1 }, data: { mode: 'LIVE' } });
    const report = await queue.report({ filter: 'errors' }, now);
    expect(report).toMatchObject({
      page: 1,
      total: 2,
      summary: {
        pending: 2,
        ready: 1,
        attention: 2,
        latestProcessingAt: before.toISOString(),
        latestIssue: null,
      },
    });
    expect(report.items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          referenceId: dead.id,
          orderNumber: dead.orderNumber,
          status: 'DEAD_LETTER',
          attempts: 8,
          reason: 'OTHER',
          canRetry: true,
          lastAttemptAt: before.toISOString(),
          nextRetryAt: null,
        }),
        expect.objectContaining({
          referenceId: attribution.id,
          recipient: 'REFERRER',
          reason: 'PROCESSING_ERROR',
          canRetry: false,
          lastAttemptAt: null,
          nextRetryAt: after.toISOString(),
        }),
      ]),
    );

    const byOrder = await queue.report({ q: due.orderNumber.toLowerCase(), page: 10 }, now);
    expect(byOrder).toMatchObject({ total: 3, page: 1 });
    expect(byOrder.items.map((item) => item.orderId)).toEqual([due.id, due.id, due.id]);
    await expect(
      queue.report({ filter: 'purchase', q: attribution.id }, now),
    ).resolves.toMatchObject({
      total: 0,
      items: [],
    });

    await db.growthCreditIssuanceControl.update({ where: { id: 1 }, data: { mode: 'PAUSED' } });
    await expect(queue.report({}, now)).resolves.toMatchObject({
      summary: { pending: 3, ready: 0, attention: 2 },
    });
    await db.purchaseRewardJob.update({ where: { orderId: dead.id }, data: { reviewHeldAt: now } });
    await expect(queue.report({ q: dead.id }, now)).resolves.toMatchObject({
      items: [{ reason: 'REVIEW_HOLD', canRetry: false }],
    });

    const policy = await db.rewardPolicyVersion.create({
      data: {
        requestId: randomUUID(),
        definition: { enabled: true },
        createdById: buyer.id,
        effectiveAt: before,
        publishedAt: before,
        publishedById: buyer.id,
      },
    });
    await db.payment.create({
      data: {
        orderId: due.id,
        status: 'PAID',
        createdAt: orderCreatedAt,
        paidAt: before,
        amountToman: 1_000,
      },
    });
    await new WalletLedgerService(db).grant({
      source: 'PURCHASE',
      sourceKey: due.id,
      orderId: due.id,
      userId: buyer.id,
      expiresAt: null,
      policyVersion: policy.version,
      amountToman: 100,
      idempotencyKey: `purchase-reward:grant:${due.id}`,
    });
    const issued = await db.walletLot.findUniqueOrThrow({
      where: { source_sourceKey: { source: 'PURCHASE', sourceKey: due.id } },
    });
    await expect(queue.report({}, issued.createdAt)).resolves.toMatchObject({
      summary: { latestIssue: { source: 'PURCHASE', occurredAt: issued.createdAt.toISOString() } },
    });
  } finally {
    await close();
  }
}, 120_000);
