import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron } from '@nestjs/schedule';
import type { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import { dailyPurchaseScope } from '../orders/daily-purchase-scope';
import { asTehranDay, dateForDay } from '../orders/order-planning-calendar';
import { AdminMessageSender } from './admin-message.sender';
import { orderAlertRecipientUser } from './admin-order-notification-outbox.service';

const maxBodyLength = 3600;
const maxPartsPerTick = 5;
const persianDate = new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
  dateStyle: 'long',
  timeZone: 'UTC',
});
const number = new Intl.NumberFormat('fa-IR');
const orderSelect = {
  id: true,
  orderNumber: true,
  shippingAddress: {
    select: {
      recipientName: true,
      province: true,
      city: true,
      addressLine: true,
      postalCode: true,
    },
  },
  items: {
    where: { removedAt: null, quantity: { gt: 0 } },
    orderBy: { id: 'asc' },
    select: {
      productNameSnapshot: true,
      variantNameSnapshot: true,
      sizeLabelSnapshot: true,
      quantity: true,
    },
  },
} satisfies Prisma.OrderSelect;

type DigestOrder = Prisma.OrderGetPayload<{ select: typeof orderSelect }>;

function singleLine(value: string | null | undefined) {
  return value?.replace(/\s+/gu, ' ').trim() ?? '';
}

export function formatDailyPurchaseDigest(day: Date, orders: DigestOrder[], adminOrigin: string) {
  const quantity = orders.reduce(
    (total, order) => total + order.items.reduce((count, item) => count + item.quantity, 0),
    0,
  );
  const header = `سفارش‌های امروز به تاریخ ${persianDate.format(day)}\nتعداد کل اقلام: ${number.format(quantity)}`;
  const bodies: string[] = [];
  let body = '';
  const append = (line: string) => {
    if (body && body.length + line.length + 1 > maxBodyLength) {
      bodies.push(body.trim());
      body = '';
    }
    body += `${line}\n`;
  };

  for (const order of orders) {
    const address = order.shippingAddress;
    const orderQuantity = order.items.reduce((count, item) => count + item.quantity, 0);
    append(`سفارش ${singleLine(order.orderNumber)} · ${number.format(orderQuantity)} قلم`);
    append(`گیرنده: ${singleLine(address?.recipientName) || 'ثبت نشده'}`);
    const street = [address?.province, address?.city, address?.addressLine]
      .map(singleLine)
      .filter(Boolean);
    if (address?.postalCode) street.push(`کد پستی ${singleLine(address.postalCode)}`);
    append(`نشانی: ${street.join('، ') || 'ثبت نشده'}`);
    append(new URL(`/orders/${order.id}`, adminOrigin).toString());
    for (const item of order.items) {
      const name = [
        ...new Set(
          [item.productNameSnapshot, item.variantNameSnapshot, item.sizeLabelSnapshot]
            .map(singleLine)
            .filter(Boolean),
        ),
      ].join(' · ');
      append(`• ${number.format(item.quantity)} × ${name}`);
    }
    append('');
  }
  bodies.push(body.trim() || 'سفارشی با موعد تأمین امروز در فهرست خرید نیست.');
  return bodies.map(
    (part, index) =>
      `${header}${bodies.length > 1 ? `\nبخش ${number.format(index + 1)} از ${number.format(bodies.length)}` : ''}\n\n${part}`,
  );
}

@Injectable()
export class DailyPurchaseDigestWorker {
  private readonly logger = new Logger(DailyPurchaseDigestWorker.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly sender: AdminMessageSender,
  ) {}

  // Subsequent ticks in the hour cover a late start or reports with several parts.
  @Cron('0 * 8 * * *', { timeZone: 'Asia/Tehran', waitForCompletion: true })
  async scheduledReport() {
    try {
      await this.sendDailyReport();
    } catch {
      this.logger.error('Daily purchase report could not be processed.');
    }
  }

  async sendDailyReport(now = new Date()) {
    const chatId = this.config.get<string>('ADMIN_DAILY_PURCHASE_TELEGRAM_CHAT_ID');
    if (!chatId || !/^-100[0-9]{6,25}$/.test(chatId)) return;

    const recipient = await this.prisma.adminMessageRecipient.findFirst({
      where: { telegramChatId: chatId, user: orderAlertRecipientUser },
      select: { userId: true },
    });
    if (!recipient) return;

    const calendarDay = asTehranDay(now);
    const day = dateForDay(calendarDay);
    // Clear abandoned payloads without re-sending possibly delivered parts.
    await this.prisma.dailyPurchaseDigestDelivery.updateMany({
      where: {
        OR: [
          { day: { lt: day }, status: { in: ['PENDING', 'PROCESSING'] } },
          { day, status: 'PROCESSING', claimedAt: { lt: new Date(+now - 10 * 60_000) } },
        ],
      },
      data: { status: 'UNKNOWN', message: null, processedAt: now, claimedAt: null },
    });
    await this.stageReport(day, calendarDay, chatId);

    for (let index = 0; index < maxPartsPerTick; index++) {
      const part = await this.prisma.dailyPurchaseDigestDelivery.findFirst({
        where: { day, status: { in: ['PENDING', 'PROCESSING'] } },
        orderBy: { part: 'asc' },
      });
      if (!part?.message || part.status !== 'PENDING' || part.telegramChatId !== chatId) return;

      const key = { day, part: part.part };
      const claimed = await this.prisma.dailyPurchaseDigestDelivery.updateMany({
        where: { ...key, status: 'PENDING', telegramChatId: chatId },
        data: { status: 'PROCESSING', claimedAt: now },
      });
      if (claimed.count !== 1) return;

      let status: 'SENT' | 'UNKNOWN' = 'SENT';
      try {
        await this.sender.send('TELEGRAM', chatId, part.message);
      } catch {
        status = 'UNKNOWN';
        this.logger.warn(
          `Daily purchase report ${calendarDay} part ${part.part} delivery unconfirmed.`,
        );
      }
      await this.prisma.dailyPurchaseDigestDelivery.updateMany({
        where: { ...key, status: 'PROCESSING', claimedAt: now },
        data: { status, message: null, processedAt: new Date(), claimedAt: null },
      });
    }
  }

  private async stageReport(day: Date, calendarDay: string, chatId: string) {
    if (
      await this.prisma.dailyPurchaseDigestDelivery.findFirst({
        where: { day },
        select: { part: true },
      })
    )
      return;
    const adminOrigin = this.config.get<string>('ADMIN_APP_ORIGIN', 'http://localhost:3002');
    await this.prisma.$transaction(async (transaction) => {
      await transaction.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`daily-purchase-digest:${calendarDay}`}))`;
      if (
        await transaction.dailyPurchaseDigestDelivery.findFirst({
          where: { day },
          select: { part: true },
        })
      )
        return;

      const orders = await transaction.order.findMany({
        where: { items: { some: dailyPurchaseScope(day) } },
        select: orderSelect,
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      });
      const messages = formatDailyPurchaseDigest(day, orders, adminOrigin);
      await transaction.dailyPurchaseDigestDelivery.createMany({
        data: messages.map((message, index) => ({
          day,
          part: index + 1,
          telegramChatId: chatId,
          message,
        })),
      });
    });
  }
}
