import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { StoreMaintenanceException } from '../../common/errors/store-maintenance.exception';
import type { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import { AuditService } from '../audit/audit.service';
import type {
  AdminStoreMaintenanceDto,
  UpdateStoreMaintenanceDto,
} from './dto/store-maintenance.dto';

const settingsId = 'site';
const select = {
  storeMaintenanceMode: true,
  storeWebsiteOrdersPaused: true,
  storeNewPaymentsPaused: true,
  storeSocialOrdersPaused: true,
  storeMaintenanceMessage: true,
  storeMaintenanceUntil: true,
  storeMaintenanceRevision: true,
  contactPhoneNumbers: true,
} satisfies Prisma.SiteSettingsSelect;

type Settings = Prisma.SiteSettingsGetPayload<{ select: typeof select }>;
type Operation = 'websiteOrdersPaused' | 'newPaymentsPaused' | 'socialOrdersPaused';
export const maintenanceMessages: Record<Operation, string> = {
  websiteOrdersPaused: 'ثبت سفارش جدید سایت موقتاً متوقف است.',
  newPaymentsPaused: 'شروع پرداخت جدید موقتاً متوقف است.',
  socialOrdersPaused: 'ثبت سفارش جدید سوشال موقتاً متوقف است.',
};

function storedSettings(row: Settings | null): UpdateStoreMaintenanceDto {
  return {
    mode: row?.storeMaintenanceMode ?? 'NORMAL',
    websiteOrdersPaused: row?.storeWebsiteOrdersPaused ?? false,
    newPaymentsPaused: row?.storeNewPaymentsPaused ?? false,
    socialOrdersPaused: row?.storeSocialOrdersPaused ?? false,
    message: row?.storeMaintenanceMessage ?? null,
    until: row?.storeMaintenanceUntil?.toISOString() ?? null,
    revision: row?.storeMaintenanceRevision ?? 0,
  };
}

@Injectable()
export class StoreMaintenanceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  private read(db: Prisma.TransactionClient) {
    return db.siteSettings.findUnique({ where: { id: settingsId }, select });
  }

  async publicStatus() {
    const row = await this.read(this.prisma);
    const config = storedSettings(row);
    return {
      mode: config.mode,
      websiteOrdersPaused: config.mode !== 'NORMAL' || config.websiteOrdersPaused,
      newPaymentsPaused: config.mode !== 'NORMAL' || config.newPaymentsPaused,
      message: config.message,
      until: config.until,
      contactPhone:
        row?.contactPhoneNumbers.find((phone) => /^\+?[0-9]{7,15}$/.test(phone)) ?? null,
    };
  }

  // Acquire before order/payment locks. A state change waits for admitted transactions
  // and a transaction entering afterwards sees the new revision under READ COMMITTED.
  async enter(tx: Prisma.TransactionClient) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock_shared(413820, 25)`;
    return storedSettings(await this.read(tx));
  }

  requireAllowed(config: UpdateStoreMaintenanceDto, operation: Operation) {
    if (config.mode !== 'NORMAL' || config[operation]) {
      throw new StoreMaintenanceException(maintenanceMessages[operation], config.until);
    }
  }

  private async operationalCounts(tx: Prisma.TransactionClient, config: UpdateStoreMaintenanceDto) {
    const openPaymentAttempts = await tx.paymentAttempt.count({
      where: {
        OR: [
          {
            status: { in: ['CREATED', 'REDIRECTED', 'AWAITING_REVIEW', 'RECONCILIATION_REQUIRED'] },
          },
          {
            status: 'FAILED',
            authority: { not: null },
            nextGatewayInquiryAt: { not: null },
            initiationRecoveryResolution: null,
          },
          { reconciliation: { is: { status: 'OPEN' } } },
        ],
      },
    });
    const activeReservations = await tx.order.count({
      // Include expired holds until the normal expiration workflow actually releases them.
      where: { status: 'PENDING_PAYMENT' },
    });
    return {
      openPaymentAttempts,
      activeReservations,
      canStopDatabase:
        (config.mode !== 'NORMAL' ||
          (config.websiteOrdersPaused && config.newPaymentsPaused && config.socialOrdersPaused)) &&
        openPaymentAttempts === 0 &&
        activeReservations === 0,
    };
  }

  adminStatus(): Promise<AdminStoreMaintenanceDto> {
    return this.prisma.$transaction(async (tx) => {
      const config = await this.enter(tx);
      return { ...config, ...(await this.operationalCounts(tx, config)) };
    });
  }

  async update(
    input: UpdateStoreMaintenanceDto,
    actorUserId: string,
  ): Promise<AdminStoreMaintenanceDto> {
    const until = input.until ? new Date(input.until) : null;
    if (until && (!/(?:Z|[+-]\d{2}:\d{2})$/i.test(input.until!) || !Number.isFinite(+until))) {
      throw new BadRequestException('زمان بازگشت باید همراه منطقهٔ زمانی باشد.');
    }
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(413820, 25)`;
      const previous = storedSettings(await this.read(tx));
      if (previous.revision !== input.revision) {
        throw new ConflictException('تنظیمات تغییر کرده است. صفحه را تازه کنید.');
      }
      const data = {
        storeMaintenanceMode: input.mode,
        storeWebsiteOrdersPaused: input.websiteOrdersPaused,
        storeNewPaymentsPaused: input.newPaymentsPaused,
        storeSocialOrdersPaused: input.socialOrdersPaused,
        storeMaintenanceMessage: input.message?.trim() || null,
        storeMaintenanceUntil: until,
        storeMaintenanceRevision: previous.revision + 1,
      };
      const saved = storedSettings(
        await tx.siteSettings.upsert({
          where: { id: settingsId },
          create: { id: settingsId, ...data },
          update: data,
          select,
        }),
      );
      await this.audit.record(
        {
          actorUserId,
          action: 'PUT /site-settings/maintenance',
          resource: 'site-settings',
          title: 'تغییر وضعیت تعمیرات فروشگاه',
          entityName: null,
          operationType: 'UPDATE',
          changes: (
            [
              ['mode', 'وضعیت فروشگاه'],
              ['websiteOrdersPaused', 'توقف سفارش سایت'],
              ['newPaymentsPaused', 'توقف پرداخت تازه'],
              ['socialOrdersPaused', 'توقف سفارش سوشال'],
              ['message', 'پیام عمومی'],
              ['until', 'زمان بازگشت'],
            ] as const
          ).flatMap(([field, label]) =>
            previous[field] === saved[field]
              ? []
              : [{ field, label, before: previous[field], after: saved[field] }],
          ),
          resourceId: null,
          method: 'PUT',
          path: '/api/v1/site-settings/maintenance',
          statusCode: 200,
          outcome: 'SUCCESS',
          ipAddress: null,
          userAgent: null,
          requestId: null,
          durationMs: 0,
          metadata: null,
        },
        tx,
      );
      return { ...saved, ...(await this.operationalCounts(tx, saved)) };
    });
  }
}
