import { ConfigService } from '@nestjs/config';
import { jest } from '@jest/globals';
import { randomUUID } from 'node:crypto';
import { NotificationOutboxWorker } from '../src/modules/notifications/notification-outbox.worker';
import { WalletCreditNotificationsService } from '../src/modules/notifications/wallet-credit-notifications.service';
import { WalletLedgerService } from '../src/modules/wallet/wallet-ledger.service';
import { createIsolatedTestDatabase } from './support/isolated-test-database';
import { seedReferralPurchase } from './support/referral-purchase';

it('queues one transactional SMS on activation and retries without altering the activated credit', async () => {
  const { db, close } = await createIsolatedTestDatabase();
  const config = new ConfigService();
  const wallet = new WalletLedgerService(db, config);
  const notifications = new WalletCreditNotificationsService(db, config);
  const sendMessage = jest
    .fn<() => Promise<void>>()
    .mockRejectedValueOnce(new Error('Provider unavailable'))
    .mockResolvedValue(undefined);
  const worker = new NotificationOutboxWorker(
    db,
    { sendOtp: async () => undefined, sendMessage },
    config,
    notifications,
  );
  try {
    const user = await db.user.create({
      data: { phone: '+989120115001', phoneVerifiedAt: new Date() },
    });
    const order = await seedReferralPurchase(db, user.id);
    const effectiveAt = new Date(Date.now() - 86_400_000);
    const policy = await db.rewardPolicyVersion.create({
      data: {
        requestId: randomUUID(),
        createdById: user.id,
        publishedById: user.id,
        publishedAt: effectiveAt,
        effectiveAt,
        definition: { enabled: true },
      },
    });
    const initialSettings = await notifications.settings();
    expect(initialSettings).toMatchObject({ expiryNoticeDays: 7, expiryUrgentDays: 7 });
    await expect(notifications.customer(user.id)).resolves.toMatchObject({ expiryNoticeDays: 7 });
    await notifications.updateSettings({
      expectedVersion: initialSettings.version,
      activationSmsEnabled: true,
      activationIntervalMinutes: 15,
      expiryInAppEnabled: true,
      expiryNoticeDays: 30,
      expiryUrgentDays: 7,
    });
    await expect(
      notifications.updatePreferences(user.id, {
        activationSmsEnabled: true,
        expiryInAppEnabled: true,
      }),
    ).resolves.toMatchObject({ expiryNoticeDays: 30 });
    const expiresAt = new Date(Date.now() + 2 * 86_400_000);
    const grant = await wallet.grant({
      userId: user.id,
      orderId: order.id,
      source: 'PURCHASE',
      sourceKey: order.id,
      policyVersion: policy.version,
      amountToman: 30_000,
      expiresAt,
      idempotencyKey: randomUUID(),
    });
    await expect(
      db.notificationOutboxEvent.count({ where: { type: 'WALLET_CREDIT_ACTIVATED' } }),
    ).resolves.toBe(0);
    const activation = {
      userId: user.id,
      lotId: grant.movements[0].lotId,
      idempotencyKey: randomUUID(),
    };
    await wallet.revokeGrant({
      userId: user.id,
      lotId: activation.lotId,
      amountToman: 5_000,
      idempotencyKey: randomUUID(),
    });
    await wallet.activate(activation);
    await wallet.activate({ ...activation, idempotencyKey: randomUUID() });
    const event = await db.notificationOutboxEvent.findUniqueOrThrow({
      where: { deduplicationKey: `wallet-credit:activated:${activation.lotId}` },
    });
    await db.notificationOutboxEvent.update({
      where: { id: event.id },
      data: { nextAttemptAt: effectiveAt },
    });
    await db.user.update({ where: { id: user.id }, data: { phoneVerifiedAt: null } });
    await worker.dispatchPending();
    await expect(wallet.balance(user.id)).resolves.toMatchObject({ availableToman: 25_000 });
    await expect(
      db.notificationOutboxEvent.findUnique({ where: { id: event.id } }),
    ).resolves.toMatchObject({
      status: 'FAILED',
      attempts: 1,
      lastError: 'WALLET_SMS_PHONE_UNAVAILABLE',
    });
    expect(sendMessage).not.toHaveBeenCalled();
    await db.user.update({ where: { id: user.id }, data: { phoneVerifiedAt: new Date() } });
    await db.notificationOutboxEvent.update({
      where: { id: event.id },
      data: { nextAttemptAt: effectiveAt },
    });
    await worker.dispatchPending();
    await expect(
      db.notificationOutboxEvent.findUnique({ where: { id: event.id } }),
    ).resolves.toMatchObject({
      status: 'FAILED',
      attempts: 2,
    });
    const customer = await notifications.customer(user.id);
    expect(customer.expiryReminder).toMatchObject({
      urgent: true,
      amountToman: 25_000,
      expiresAt: expiresAt.toISOString(),
      remainingMilliseconds: expect.any(Number),
    });
    expect(customer.activity.map(({ kind, amountToman }) => ({ kind, amountToman }))).toEqual([
      { kind: 'ACTIVATE', amountToman: 25_000 },
      { kind: 'REVOKE_GRANT', amountToman: 5_000 },
      { kind: 'GRANT', amountToman: 30_000 },
    ]);
    expect((await notifications.customer(user.id)).activity).toEqual(customer.activity);
    await db.notificationOutboxEvent.update({
      where: { id: event.id },
      data: { nextAttemptAt: effectiveAt },
    });
    // Move the last dispatch into the past so retry can claim the next interval.
    await db.walletNotificationPreference.update({
      where: { userId: user.id },
      data: { lastDispatchAt: effectiveAt },
    });
    await worker.dispatchPending();
    await worker.dispatchPending();
    await expect(
      db.notificationOutboxEvent.findUnique({ where: { id: event.id } }),
    ).resolves.toMatchObject({
      status: 'SENT',
      attempts: 3,
    });
    expect(sendMessage).toHaveBeenCalledTimes(2);
    const expiryDate = expiresAt.toLocaleDateString('fa-IR', {
      timeZone: 'Asia/Tehran',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    expect(sendMessage).toHaveBeenLastCalledWith({
      phone: user.phone,
      text: `گالری حمیدیان\nاعتبار ۲۵٬۰۰۰ تومان فعال شد.\nتاریخ انقضا ${expiryDate}.`,
    });
    const referralCredit = await wallet.grant({
      userId: user.id,
      orderId: order.id,
      source: 'REFERRAL',
      sourceKey: randomUUID(),
      policyVersion: policy.version,
      amountToman: 15_000,
      expiresAt: new Date(Date.now() + 2 * 86_400_000),
      idempotencyKey: randomUUID(),
    });
    await wallet.activate({
      userId: user.id,
      lotId: referralCredit.movements[0].lotId,
      idempotencyKey: randomUUID(),
    });
    const queued = await db.notificationOutboxEvent.update({
      where: { deduplicationKey: `wallet-credit:activated:${referralCredit.movements[0].lotId}` },
      data: { nextAttemptAt: effectiveAt },
    });
    await worker.dispatchPending();
    await expect(
      db.notificationOutboxEvent.findUnique({ where: { id: queued.id } }),
    ).resolves.toMatchObject({
      status: 'PENDING',
      attempts: 0,
      nextAttemptAt: expect.any(Date),
    });
    await notifications.updatePreferences(user.id, {
      activationSmsEnabled: false,
      expiryInAppEnabled: false,
    });
    await notifications.updatePreferences(user.id, {
      activationSmsEnabled: true,
      expiryInAppEnabled: false,
    });
    await db.notificationOutboxEvent.update({
      where: { id: queued.id },
      data: { nextAttemptAt: effectiveAt },
    });
    await worker.dispatchPending();
    await expect(
      db.notificationOutboxEvent.findUnique({ where: { id: queued.id } }),
    ).resolves.toMatchObject({
      status: 'SKIPPED',
      lastError: 'WALLET_SMS_DISABLED',
    });
    await expect(notifications.customer(user.id)).resolves.toMatchObject({ expiryReminder: null });
    expect(sendMessage).toHaveBeenCalledTimes(2);

    async function activateExtraCredit() {
      const credit = await wallet.grant({
        userId: user.id,
        orderId: order.id,
        source: 'REFERRAL',
        sourceKey: randomUUID(),
        policyVersion: policy.version,
        amountToman: 1_000,
        expiresAt,
        idempotencyKey: randomUUID(),
      });
      const { lotId } = credit.movements[0];
      await wallet.activate({ userId: user.id, lotId, idempotencyKey: randomUUID() });
      return { deduplicationKey: `wallet-credit:activated:${lotId}` };
    }
    const queuedBeforeOff = await activateExtraCredit();
    await db.notificationOutboxEvent.update({
      where: queuedBeforeOff,
      data: { nextAttemptAt: effectiveAt },
    });
    config.set('WALLET_ACTIVATION_SMS_ENABLED', false);
    await worker.dispatchPending();
    await expect(
      db.notificationOutboxEvent.findUnique({ where: queuedBeforeOff }),
    ).resolves.toMatchObject({
      status: 'SKIPPED',
      lastError: 'WALLET_SMS_DISABLED',
    });
    const activatedWhileOff = await activateExtraCredit();
    await expect(
      db.notificationOutboxEvent.findUnique({ where: activatedWhileOff }),
    ).resolves.toBeNull();
    await expect(wallet.balance(user.id)).resolves.toMatchObject({ availableToman: 42_000 });
    await expect(notifications.customer(user.id)).resolves.toMatchObject({ smsAvailable: false });
    expect(sendMessage).toHaveBeenCalledTimes(2);
  } finally {
    await close();
  }
}, 120_000);

it('extends active credit once and never reminds the customer of spendability after expiry', async () => {
  const { db, close } = await createIsolatedTestDatabase();
  const config = new ConfigService({ WALLET_ACTIVATION_SMS_ENABLED: false });
  const wallet = new WalletLedgerService(db, config);
  const notifications = new WalletCreditNotificationsService(db, config);
  try {
    const customer = await db.user.create({ data: { phone: '+989120115011' } });
    const actor = await db.user.create({ data: { phone: '+989120115012' } });
    const order = await seedReferralPurchase(db, customer.id);
    const day = 86_400_000;
    const now = Date.now();
    const policy = await db.rewardPolicyVersion.create({
      data: {
        requestId: randomUUID(),
        createdById: actor.id,
        publishedById: actor.id,
        publishedAt: new Date(now - day),
        effectiveAt: new Date(now - day),
        definition: { enabled: true },
      },
    });
    const originalExpiry = new Date(now + day);
    const {
      movements: [{ lotId }],
    } = await wallet.grant({
      userId: customer.id,
      orderId: order.id,
      source: 'PURCHASE',
      sourceKey: order.id,
      amountToman: 30_000,
      policyVersion: policy.version,
      expiresAt: originalExpiry,
      idempotencyKey: 'expiry-test-grant',
    });
    await wallet.activate({ userId: customer.id, lotId, idempotencyKey: 'expiry-test-activate' });
    await expect(notifications.customer(customer.id)).resolves.toMatchObject({
      expiryReminder: { amountToman: 30_000, expiresAt: originalExpiry.toISOString() },
    });
    const request = {
      lotId,
      requestId: randomUUID(),
      reason: 'تمدید آزمایشی بستهٔ مشتری',
      expectedExpiresAt: originalExpiry.toISOString(),
      expiresAt: new Date(now + 10 * day).toISOString(),
    };
    const [extension, replay] = await Promise.all([
      wallet.extendExpiry(customer.id, actor.id, request),
      wallet.extendExpiry(customer.id, actor.id, request),
    ]);
    expect(replay).toEqual(extension);
    await expect(
      wallet.extendExpiry(customer.id, actor.id, { ...request, requestId: randomUUID() }),
    ).rejects.toMatchObject({ status: 409 });
    await expect(wallet.extendExpiry(actor.id, actor.id, request)).rejects.toMatchObject({
      status: 409,
    });
    await expect(wallet.expiryManagement(customer.id, {})).resolves.toMatchObject({
      lots: [{ id: lotId, availableToman: 30_000, expiresAt: request.expiresAt }],
      history: [
        {
          lotId,
          actorUserId: actor.id,
          previousExpiresAt: request.expectedExpiresAt,
          expiresAt: request.expiresAt,
          reason: request.reason,
        },
      ],
    });
    await expect(notifications.customer(customer.id)).resolves.toMatchObject({
      expiryReminder: null,
    });
    await expect(db.notificationOutboxEvent.count()).resolves.toBe(0);

    // Use a separate historical lot to model an expiry that the worker has yet to record.
    const oldCredit = await wallet.grant({
      userId: customer.id,
      orderId: order.id,
      source: 'REFERRAL',
      sourceKey: randomUUID(),
      policyVersion: policy.version,
      amountToman: 10_000,
      expiresAt: originalExpiry,
      idempotencyKey: 'historical-grant',
    });
    const oldId = oldCredit.movements[0].lotId;
    await wallet.activate({
      userId: customer.id,
      lotId: oldId,
      idempotencyKey: 'historical-activation',
    });
    await db.walletLot.update({
      where: { id: oldId },
      data: {
        createdAt: new Date(now - day),
        activatedAt: new Date(now - day / 2),
        expiresAt: new Date(now - 60_000),
      },
    });
    await expect(notifications.customer(customer.id)).resolves.toMatchObject({
      expiryReminder: null,
    });
    await expect(wallet.balance(customer.id)).resolves.toMatchObject({ availableToman: 30_000 });
    await wallet.expire({ userId: customer.id, lotId: oldId, idempotencyKey: 'historical-expiry' });
    await expect(notifications.customer(customer.id)).resolves.toMatchObject({
      expiryReminder: null,
      activity: expect.arrayContaining([
        expect.objectContaining({ kind: 'EXPIRE', amountToman: 10_000 }),
      ]),
    });
  } finally {
    await close();
  }
}, 120_000);
