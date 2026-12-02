import { BadRequestException, ConflictException, Injectable, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, randomUUID } from 'node:crypto';
import type {
  NotificationOutboxEventType,
  Prisma,
  WalletNotificationSettings,
} from '../../generated/prisma/client';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import { normalizeIranianMobile } from '../auth/phone-normalizer';
import type { SendSmsTemplateMessage } from '../auth/sms-sender.port';
import { spendableWalletLots } from '../wallet/wallet-ledger';
import {
  walletNoticeKinds,
  type WalletActivityNoticeDto,
} from './dto/wallet-credit-notification.dto';
import type {
  UpdateWalletNotificationSettingsDto,
  WalletCustomerNotificationsDto,
  WalletNotificationPreferencesDto,
  WalletNotificationSettingsDto,
} from './dto/wallet-credit-notification.dto';

const dayMs = 86_400_000;
const minuteMs = 60_000;
const activityLimit = 8;
const date = new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
  timeZone: 'Asia/Tehran',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

function smsDate(expiresAt: Date) {
  const { day, month, year, hour, minute } = Object.fromEntries(
    date.formatToParts(expiresAt).map(({ type, value }) => [type, value]),
  );
  return `${day} ${month} ${year} ساعت ${hour}:${minute}`;
}

function templateVersion(kind: 'activation' | 'expiry', template: string) {
  return createHash('sha256')
    .update(`wallet-${kind}-lookup-v1:${template}`)
    .digest('hex')
    .slice(0, 32);
}

async function databaseNow(tx: Prisma.TransactionClient) {
  const [{ now }] = await tx.$queryRaw<{ now: Date }[]>`
    SELECT clock_timestamp()::timestamptz(3) AS now
  `;
  return now;
}

async function lockWalletSms(tx: Prisma.TransactionClient, userId: string) {
  await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended('wallet-sms:' || ${userId}::uuid::text, 0))`;
}

export async function enqueueWalletCreditActivation(
  tx: Prisma.TransactionClient,
  userId: string,
  lot: { id: string; pendingToman: number; revokedToman: number; expiresAt: Date },
  activatedAt: Date,
  template: string | undefined,
) {
  if (!template?.trim()) return;
  const version = templateVersion('activation', template.trim());
  const settings = await tx.walletNotificationSettings.findUnique({
    where: { id: 1 },
    select: { activationConsentKey: true, activationTemplateVersion: true },
  });
  if (!settings?.activationConsentKey || settings.activationTemplateVersion !== version) return;
  const preference = await tx.walletNotificationPreference.findUnique({
    where: { userId },
    select: { activationConsentKey: true },
  });
  if (!preference?.activationConsentKey) return;
  await tx.notificationOutboxEvent.createMany({
    data: {
      type: 'WALLET_CREDIT_ACTIVATED',
      aggregateType: 'WALLET_LOT',
      aggregateId: lot.id,
      deduplicationKey: `wallet-credit:activated:${lot.id}`,
      payload: {
        amountToman: lot.pendingToman,
        revokedToman: lot.revokedToman,
        expiresAt: lot.expiresAt.toISOString(),
        templateVersion: version,
        settingsConsentKey: settings.activationConsentKey,
        customerConsentKey: preference.activationConsentKey,
      },
      createdAt: activatedAt,
      nextAttemptAt: activatedAt,
    },
    skipDuplicates: true,
  });
}

@Injectable()
export class WalletCreditNotificationsService {
  constructor(
    private readonly db: PrismaService,
    @Optional() private readonly config?: ConfigService,
  ) {}

  private template(kind: 'activation' | 'expiry') {
    const key =
      kind === 'activation'
        ? 'KAVENEGAR_WALLET_ACTIVATION_TEMPLATE'
        : 'KAVENEGAR_WALLET_EXPIRY_TEMPLATE';
    const name = this.config?.get<string>(key)?.trim();
    return name ? { name, version: templateVersion(kind, name) } : undefined;
  }

  private smsEnabled(expiry: boolean) {
    if (this.config?.get<string>('SMS_PROVIDER') === 'disabled') return false;
    return expiry
      ? this.config?.get<boolean>('WALLET_EXPIRY_SMS_ENABLED') === true
      : this.config?.get<boolean>('WALLET_ACTIVATION_SMS_ENABLED') !== false;
  }

  private settingsDto(settings: WalletNotificationSettings): WalletNotificationSettingsDto {
    const activation = this.template('activation');
    const expiry = this.template('expiry');
    const exampleAmount = 250_000;
    const exampleDate = smsDate(new Date('2027-03-21T12:00:00Z'));
    return {
      version: settings.version,
      activationSmsEnabled:
        settings.activationSmsEnabled && activation?.version === settings.activationTemplateVersion,
      activationTemplateAvailable: !!activation,
      activationIntervalMinutes: settings.activationIntervalMinutes,
      expiryInAppEnabled: settings.expiryInAppEnabled,
      expiryNoticeDays: settings.expiryNoticeDays,
      expiryUrgentDays: settings.expiryUrgentDays,
      expirySmsEnabled:
        settings.expirySmsEnabled && expiry?.version === settings.expirySmsTemplateVersion,
      expiryTemplateAvailable: !!expiry,
      expirySmsNoticeDays: settings.expirySmsNoticeDays,
      activationSmsPreview: `گالری حمیدیان\n${exampleAmount} تومان اعتبار در کیف پول شما فعال شد.\nمهلت استفاده تا ${exampleDate} است.`,
      expirySmsPreview: `گالری حمیدیان\nمهلت استفاده از ${exampleAmount} تومان اعتبار کیف پول شما تا ${exampleDate} است.`,
    };
  }

  async settings(): Promise<WalletNotificationSettingsDto> {
    return this.settingsDto(
      await this.db.walletNotificationSettings.findUniqueOrThrow({ where: { id: 1 } }),
    );
  }

  async updateSettings({
    expectedVersion,
    expirySmsEnabled,
    ...changes
  }: UpdateWalletNotificationSettingsDto) {
    if (changes.expiryUrgentDays > changes.expiryNoticeDays) {
      throw new BadRequestException('بازهٔ هشدار فوری باید در بازهٔ یادآوری انقضا باشد.');
    }
    const activation = this.template('activation');
    const expiry = this.template('expiry');
    if ((changes.activationSmsEnabled && !activation) || (expirySmsEnabled && !expiry)) {
      throw new BadRequestException('شناسهٔ الگوی پیامک باید در تنظیمات سرویس ثبت شود.');
    }
    return this.db.$transaction(async (tx) => {
      const current = await tx.walletNotificationSettings.findUniqueOrThrow({ where: { id: 1 } });
      const result = await tx.walletNotificationSettings.updateMany({
        where: { id: 1, version: expectedVersion },
        data: {
          ...changes,
          version: { increment: 1 },
          activationConsentKey: changes.activationSmsEnabled
            ? ((current.activationTemplateVersion === activation?.version
                ? current.activationConsentKey
                : null) ?? randomUUID())
            : null,
          activationTemplateVersion: changes.activationSmsEnabled ? activation?.version : null,
          ...(expirySmsEnabled === undefined
            ? {}
            : {
                expirySmsEnabled,
                expirySmsConsentKey: expirySmsEnabled
                  ? ((current.expirySmsTemplateVersion === expiry?.version
                      ? current.expirySmsConsentKey
                      : null) ?? randomUUID())
                  : null,
                expirySmsTemplateVersion: expirySmsEnabled ? expiry?.version : null,
              }),
        },
      });
      if (!result.count)
        throw new ConflictException('تنظیمات تغییر کرده‌اند. صفحه را دوباره بارگذاری کنید.');
      return {
        before: this.settingsDto(current),
        after: this.settingsDto(
          await tx.walletNotificationSettings.findUniqueOrThrow({ where: { id: 1 } }),
        ),
      };
    });
  }

  async updatePreferences(userId: string, input: WalletNotificationPreferencesDto) {
    await this.db.$transaction(async (tx) => {
      await lockWalletSms(tx, userId);
      const current = await tx.walletNotificationPreference.findUnique({ where: { userId } });
      const data = {
        ...input,
        ...(input.expirySmsEnabled === undefined
          ? {}
          : {
              expirySmsConsentKey: input.expirySmsEnabled
                ? (current?.expirySmsConsentKey ?? randomUUID())
                : null,
            }),
        activationConsentKey: input.activationSmsEnabled
          ? (current?.activationConsentKey ?? randomUUID())
          : null,
      };
      await tx.walletNotificationPreference.upsert({
        where: { userId },
        create: { userId, ...data },
        update: data,
      });
    });
    return this.customer(userId);
  }

  async customer(userId: string): Promise<WalletCustomerNotificationsDto> {
    return this.db.$transaction(async (tx) => {
      const [settings, preference, operations] = await Promise.all([
        tx.walletNotificationSettings.findUniqueOrThrow({ where: { id: 1 } }),
        tx.walletNotificationPreference.findUnique({ where: { userId } }),
        tx.walletOperation.findMany({
          where: { userId, kind: { in: [...walletNoticeKinds] }, entries: { some: {} } },
          orderBy: { sequence: 'desc' },
          take: activityLimit,
          select: {
            id: true,
            kind: true,
            recordedAt: true,
            entries: { select: { amountToman: true, toBucket: true } },
          },
        }),
      ]);
      const activity = operations.map(
        ({ id, kind, recordedAt, entries }): WalletActivityNoticeDto => ({
          id,
          kind: kind as WalletActivityNoticeDto['kind'],
          recordedAt: recordedAt.toISOString(),
          amountToman: entries.reduce((total, entry) => total + entry.amountToman, 0),
          expiredToman: entries.reduce(
            (total, entry) => total + (entry.toBucket === 'EXPIRED' ? entry.amountToman : 0),
            0,
          ),
        }),
      );
      const expiryEnabled = preference?.expiryInAppEnabled ?? true;
      const notice = {
        activationSmsEnabled: preference?.activationSmsEnabled ?? false,
        expiryInAppEnabled: expiryEnabled,
        smsAvailable:
          this.smsEnabled(false) &&
          settings.activationSmsEnabled &&
          this.template('activation')?.version === settings.activationTemplateVersion,
        expirySmsAvailable:
          this.smsEnabled(true) &&
          settings.expirySmsEnabled &&
          this.template('expiry')?.version === settings.expirySmsTemplateVersion,
        expirySmsEnabled: preference?.expirySmsEnabled ?? false,
        expirySmsNoticeDays: settings.expirySmsNoticeDays,
        expiryReminderAvailable: settings.expiryInAppEnabled,
        expiryNoticeDays: settings.expiryNoticeDays,
        activity,
      };
      if (!settings.expiryInAppEnabled || !expiryEnabled)
        return { ...notice, expiryReminder: null };
      const now = await databaseNow(tx);
      const where = {
        ...spendableWalletLots(userId, now),
        availableToman: { gt: 0 },
      } satisfies Prisma.WalletLotWhereInput;
      const first = await tx.walletLot.findFirst({
        where: {
          ...where,
          expiresAt: { gt: now, lte: new Date(+now + settings.expiryNoticeDays * dayMs) },
        },
        orderBy: { expiresAt: 'asc' },
        select: { expiresAt: true },
      });
      if (!first?.expiresAt) return { ...notice, expiryReminder: null };
      const { _sum } = await tx.walletLot.aggregate({
        where: { ...where, expiresAt: first.expiresAt },
        _sum: { availableToman: true },
      });
      return {
        ...notice,
        expiryReminder: _sum.availableToman
          ? {
              urgent: +first.expiresAt <= +now + settings.expiryUrgentDays * dayMs,
              amountToman: _sum.availableToman,
              expiresAt: first.expiresAt.toISOString(),
              remainingMilliseconds: +first.expiresAt - +now,
            }
          : null,
      };
    });
  }

  async enqueueExpiryReminders(limit: number) {
    const template = this.template('expiry');
    if (!template || !this.smsEnabled(true)) return;
    await this.db.$executeRaw`
      WITH candidates AS (
        SELECT l.id, l."expiresAt", s."expirySmsConsentKey" AS "settingsConsentKey",
               p."expirySmsConsentKey" AS "customerConsentKey",
               'wallet-credit:expiring:' || l.id::text || ':' ||
                 (extract(epoch FROM l."expiresAt") * 1000)::bigint::text AS "deduplicationKey"
        FROM "wallet_lots" l
        JOIN "wallet_notification_settings" s ON s.id = 1
        JOIN "wallet_notification_preferences" p ON p."userId" = l."userId"
        JOIN "users" u ON u.id = l."userId"
        LEFT JOIN "referral_grant_jobs" r ON r."lotId" = l.id
        WHERE s."expirySmsEnabled" AND s."expirySmsTemplateVersion" = ${template.version}
          AND p."expirySmsEnabled" AND u."isActive" AND u."deletedAt" IS NULL
          AND u."phoneVerifiedAt" IS NOT NULL
          AND l."activatedAt" IS NOT NULL AND l."availableToman" > 0
          AND l."expiresAt" > now()
          AND l."expiresAt" <= now() + s."expirySmsNoticeDays" * interval '24 hours'
          AND (r."lotId" IS NULL OR (r."nextAttemptAt" IS NULL AND r."recoveryDueToman" = 0))
      )
      INSERT INTO "notification_outbox_events"
        (id, type, "aggregateType", "aggregateId", "deduplicationKey", payload, "updatedAt")
      SELECT gen_random_uuid(), 'WALLET_CREDIT_EXPIRING', 'WALLET_LOT', c.id, c."deduplicationKey",
             jsonb_build_object(
               'expiresAtMillis', (extract(epoch FROM c."expiresAt") * 1000)::bigint,
               'templateVersion', ${template.version}::text,
               'settingsConsentKey', c."settingsConsentKey",
               'customerConsentKey', c."customerConsentKey"
             ), now()
      FROM candidates c
      WHERE NOT EXISTS (
        SELECT 1 FROM "notification_outbox_events" e WHERE e."deduplicationKey" = c."deduplicationKey"
      )
      ORDER BY c."expiresAt", c.id
      LIMIT ${limit}
      ON CONFLICT ("deduplicationKey") DO NOTHING
    `;
  }

  async prepareDispatch(
    event: {
      id: string;
      type: NotificationOutboxEventType;
      aggregateId: string;
      aggregateType: string;
      payload: unknown;
    },
    claimedAt: Date,
  ): Promise<SendSmsTemplateMessage | null> {
    return this.db.$transaction(async (tx) => {
      const where = { id: event.id, status: 'PROCESSING', claimedAt } as const;
      const now = await databaseNow(tx);
      const skip = async (reason: string) => {
        await tx.notificationOutboxEvent.updateMany({
          where,
          data: { status: 'SKIPPED', claimedAt: null, processedAt: now, lastError: reason },
        });
        return null;
      };
      const expiry = event.type === 'WALLET_CREDIT_EXPIRING';
      const template = this.template(expiry ? 'expiry' : 'activation');
      if (!template || !this.smsEnabled(expiry)) return skip('WALLET_SMS_DISABLED');
      if (event.aggregateType !== 'WALLET_LOT') return skip('WALLET_SMS_INVALID_EVENT');
      const origin = await tx.walletLot.findUnique({
        where: { id: event.aggregateId },
        select: { userId: true },
      });
      if (!origin) return skip('WALLET_SMS_CREDIT_UNAVAILABLE');
      await lockWalletSms(tx, origin.userId);
      await tx.$queryRaw`SELECT id FROM "wallet_notification_settings" WHERE id = 1 FOR SHARE`;
      const settings = await tx.walletNotificationSettings.findUniqueOrThrow({ where: { id: 1 } });
      const preference = await tx.walletNotificationPreference.findUnique({
        where: { userId: origin.userId },
        include: {
          user: { select: { isActive: true, deletedAt: true, phone: true, phoneVerifiedAt: true } },
        },
      });
      const payload = event.payload as {
        amountToman?: number;
        revokedToman?: number;
        expiresAt?: string;
        expiresAtMillis?: number;
        templateVersion?: string;
        settingsConsentKey?: string;
        customerConsentKey?: string;
      } | null;
      const approvedVersion = expiry
        ? settings.expirySmsTemplateVersion
        : settings.activationTemplateVersion;
      const settingsConsentKey = expiry
        ? settings.expirySmsConsentKey
        : settings.activationConsentKey;
      const customerConsentKey = expiry
        ? preference?.expirySmsConsentKey
        : preference?.activationConsentKey;
      if (
        !settingsConsentKey ||
        approvedVersion !== template.version ||
        !customerConsentKey ||
        !preference ||
        !payload ||
        payload.templateVersion !== template.version ||
        payload.settingsConsentKey !== settingsConsentKey ||
        payload.customerConsentKey !== customerConsentKey
      )
        return skip('WALLET_SMS_DISABLED');
      if (!preference.user.isActive || preference.user.deletedAt)
        return skip('WALLET_SMS_ACCOUNT_UNAVAILABLE');
      const lot = await tx.walletLot.findUniqueOrThrow({
        where: { id: event.aggregateId },
        select: {
          activatedAt: true,
          expiresAt: true,
          grantedToman: true,
          availableToman: true,
          revokedToman: true,
          referralGrantJob: { select: { nextAttemptAt: true, recoveryDueToman: true } },
        },
      });
      if (!lot.activatedAt || !lot.expiresAt || lot.expiresAt <= now) {
        return skip('WALLET_SMS_CREDIT_UNAVAILABLE');
      }
      if (lot.referralGrantJob?.nextAttemptAt || lot.referralGrantJob?.recoveryDueToman) {
        return skip('WALLET_SMS_CREDIT_UNAVAILABLE');
      }
      let amountToman: number;
      if (expiry) {
        if (payload.expiresAtMillis !== +lot.expiresAt || lot.availableToman <= 0)
          return skip('WALLET_SMS_CREDIT_UNAVAILABLE');
        amountToman = lot.availableToman;
      } else {
        if (
          typeof payload.amountToman !== 'number' ||
          !Number.isInteger(payload.amountToman) ||
          payload.amountToman <= 0 ||
          typeof payload.revokedToman !== 'number' ||
          !Number.isInteger(payload.revokedToman) ||
          payload.revokedToman < 0 ||
          payload.amountToman + payload.revokedToman !== lot.grantedToman ||
          payload.expiresAt !== lot.expiresAt.toISOString()
        )
          return skip('WALLET_SMS_INVALID_EVENT');
        if (lot.revokedToman > payload.revokedToman) return skip('WALLET_SMS_CREDIT_UNAVAILABLE');
        amountToman = payload.amountToman;
      }
      if (!preference.user.phoneVerifiedAt) throw new Error('WALLET_SMS_PHONE_UNAVAILABLE');
      let phone: string;
      try {
        phone = normalizeIranianMobile(preference.user.phone);
      } catch {
        throw new Error('WALLET_SMS_PHONE_UNAVAILABLE');
      }
      const nextSlot = new Date(
        Math.max(
          +now,
          preference.lastDispatchAt
            ? +preference.lastDispatchAt + settings.activationIntervalMinutes * minuteMs
            : 0,
          expiry ? +lot.expiresAt - settings.expirySmsNoticeDays * dayMs : 0,
        ),
      );
      if (nextSlot > now) {
        if (nextSlot >= lot.expiresAt) return skip('WALLET_SMS_CREDIT_UNAVAILABLE');
        await tx.notificationOutboxEvent.updateMany({
          where,
          data: {
            status: 'PENDING',
            claimedAt: null,
            nextAttemptAt: nextSlot,
            attempts: { decrement: 1 },
          },
        });
        return null;
      }
      const dispatching = await tx.notificationOutboxEvent.updateMany({
        where,
        data: { status: 'DISPATCHING' },
      });
      if (dispatching.count !== 1) return null;
      await tx.walletNotificationPreference.update({
        where: { userId: origin.userId },
        data: { lastDispatchAt: now },
      });
      return {
        phone,
        template: template.name,
        token: String(amountToman),
        token10: smsDate(lot.expiresAt),
      };
    });
  }
}
