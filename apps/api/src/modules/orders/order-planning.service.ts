import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { lockOrderRowForUpdate } from '../../common/order-row-lock';
import { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import { toAsciiDigits } from '../auth/phone-normalizer';
import { PublicMediaUrlService } from '../catalog/public-media-url.service';
import { socialOrderChannels } from './order-channel';
import { ORDER_ITEM_PRODUCT_PRESENTATION_SELECT } from './order-item-presentation';
import {
  orderOperationsStaff,
  socialOrderWithDeposit,
  verifiedOrderDeposit,
} from './order-supply-evidence';
import type {
  OrderPlanEntryDto,
  OrderPlanningCalendarDto,
  OrderPlanningQueueDto,
  OrderPlanningQueryDto,
  SaveOrderPlansDto,
} from './dto/order-planning.dto';
import {
  asTehranDay,
  civilDay,
  dateForDay,
  isValidDay,
  suggestOrderPlan,
  type PlanningCalendar,
} from './order-planning-calendar';

const station = 'site';
const calendarSelect = {
  orderPlanningWorkingDays: true,
  orderPlanningHolidays: true,
  orderPlanningSupplyDays: true,
  orderPlanningDispatchDays: true,
  orderPlanningCalendarRevision: true,
} satisfies Prisma.SiteSettingsSelect;

const activeOrder: Prisma.OrderWhereInput = {
  OR: [{ status: { in: ['PAID', 'PROCESSING'] } }, socialOrderWithDeposit],
};
const supplierItemSelect = {
  supplierPreparationDaysSnapshot: true,
  supplierIdSnapshot: true,
} satisfies Prisma.OrderItemSelect;

const orderSelect = {
  id: true,
  channel: true,
  paidAt: true,
  items: {
    where: { removedAt: null },
    select: supplierItemSelect,
  },
  payment: {
    select: {
      attempts: {
        where: verifiedOrderDeposit,
        orderBy: { verifiedAt: 'asc' },
        take: 1,
        select: { verifiedAt: true },
      },
    },
  },
  fulfillmentPlan: true,
} satisfies Prisma.OrderSelect;
const queueSelect = {
  ...orderSelect,
  orderNumber: true,
  status: true,
  shippingPriority: true,
  createdAt: true,
  socialCustomerName: true,
  user: { select: { firstName: true, lastName: true, phone: true } },
  shippingAddress: { select: { recipientName: true } },
  items: {
    ...orderSelect.items,
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    select: {
      ...supplierItemSelect,
      id: true,
      productNameSnapshot: true,
      quantity: true,
      sizeLabelSnapshot: true,
      variantNameSnapshot: true,
      imageMedia: { select: { storageKey: true } },
      variant: {
        select: { product: { select: { media: ORDER_ITEM_PRODUCT_PRESENTATION_SELECT.media } } },
      },
    },
  },
} satisfies Prisma.OrderSelect;
type PlanningOrder = Prisma.OrderGetPayload<{ select: typeof orderSelect }>;
type SavedPlan = NonNullable<PlanningOrder['fulfillmentPlan']>;

const pageSize = 20;
const changeSelect = {
  revision: true,
  actorId: true,
  mode: true,
  reason: true,
  before: true,
  after: true,
  createdAt: true,
} satisfies Prisma.OrderFulfillmentPlanChangeSelect;

@Injectable()
export class OrderPlanningService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly publicMediaUrl: PublicMediaUrlService,
  ) {}

  private async calendar(tx: Prisma.TransactionClient): Promise<PlanningCalendar> {
    const row = await tx.siteSettings.findUnique({
      where: { id: station },
      select: calendarSelect,
    });
    return {
      workingDays: row?.orderPlanningWorkingDays ?? [],
      holidays: row?.orderPlanningHolidays ?? [],
      defaultSupplyDays: row?.orderPlanningSupplyDays ?? null,
      dispatchDays: row?.orderPlanningDispatchDays ?? null,
      revision: row?.orderPlanningCalendarRevision ?? 0,
    };
  }

  async saveCalendar(dto: OrderPlanningCalendarDto) {
    if (dto.holidays.some((day) => !isValidDay(day)))
      throw new BadRequestException('تاریخ تعطیلی معتبر نیست.');
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(1163087686, 21)`;
      const current = await this.calendar(tx);
      if (dto.revision !== current.revision)
        throw new ConflictException('تقویم تغییر کرده است. صفحه را تازه‌سازی کنید.');
      const data = {
        orderPlanningWorkingDays: [...dto.workingDays].sort((a, b) => a - b),
        orderPlanningHolidays: [...dto.holidays].sort(),
        orderPlanningSupplyDays: dto.defaultSupplyDays ?? null,
        orderPlanningDispatchDays: dto.dispatchDays ?? null,
        orderPlanningCalendarRevision: current.revision + 1,
      };
      await tx.siteSettings.upsert({
        where: { id: station },
        create: { id: station, ...data },
        update: data,
      });
      return this.calendar(tx);
    });
  }

  async list(query: OrderPlanningQueryDto) {
    const today = asTehranDay(new Date());
    const date = dateForDay(today);
    const filters: Prisma.OrderWhereInput[] = [
      query.state === 'history'
        ? {
            status: { in: ['SHIPPED', 'DELIVERED', 'CANCELLED', 'EXPIRED'] },
            fulfillmentPlan: { isNot: null },
          }
        : activeOrder,
    ];
    if (query.state === 'unplanned') filters.push({ fulfillmentPlan: { is: null } });
    if (query.state === 'planned') filters.push({ fulfillmentPlan: { isNot: null } });
    if (query.state === 'today') filters.push({ fulfillmentPlan: { is: { supplyDay: date } } });
    if (query.state === 'late')
      filters.push({ fulfillmentPlan: { is: { supplyDay: { lt: date } } } });
    if (query.state === 'urgent') filters.push({ shippingPriority: 'URGENT' });
    if (query.channel)
      filters.push({
        channel: query.channel === 'SOCIAL' ? { in: [...socialOrderChannels] } : query.channel,
      });
    if (query.orderId) filters.push({ id: query.orderId });
    if (query.owner)
      filters.push({
        fulfillmentPlan: {
          is: {
            OR: [{ supplyOwnerId: query.owner }, { dispatchOwnerId: query.owner }],
          },
        },
      });
    for (const term of toAsciiDigits(query.q?.trim() ?? '')
      .split(/\s+/)
      .filter(Boolean)) {
      const search = { contains: term.replace(/[\\%_]/g, '\\$&'), mode: 'insensitive' as const };
      filters.push({
        OR: [
          { orderNumber: search },
          { socialCustomerName: search },
          { user: { is: { OR: [{ firstName: search }, { lastName: search }] } } },
        ],
      });
    }
    return this.prisma.$transaction(
      async (tx) => {
        const where = { AND: filters };
        const total = await tx.order.count({ where });
        const page = Math.min(query.page ?? 1, Math.max(1, Math.ceil(total / pageSize)));
        const orders = await tx.order.findMany({
          where,
          select: queueSelect,
          skip: (page - 1) * pageSize,
          take: pageSize,
          orderBy: [
            { shippingPriority: 'desc' },
            { fulfillmentPlan: { supplyDay: 'asc' } },
            { createdAt: 'asc' },
            { id: 'asc' },
          ],
        });
        const calendar = await this.calendar(tx);
        const suppliers = await this.suppliers(tx, orders);
        const people = await tx.user.findMany({
          where: orderOperationsStaff,
          orderBy: [{ firstName: 'asc' }, { lastName: 'asc' }, { id: 'asc' }],
          select: { id: true, firstName: true, lastName: true, phone: true },
        });
        const recentChanges =
          query.orderId && orders[0]?.fulfillmentPlan
            ? await tx.orderFulfillmentPlanChange.findMany({
                where: { orderId: query.orderId },
                orderBy: { revision: 'desc' },
                take: 30,
                select: changeSelect,
              })
            : [];
        if (query.orderId && recentChanges.length === 30 && recentChanges[29].revision > 1) {
          const original = await tx.orderFulfillmentPlanChange.findFirst({
            where: { orderId: query.orderId, revision: 1 },
            select: changeSelect,
          });
          if (original) recentChanges.push(original);
        }
        const actors = recentChanges.length
          ? await tx.user.findMany({
              where: { id: { in: [...new Set(recentChanges.map((change) => change.actorId))] } },
              select: { id: true, firstName: true, lastName: true },
            })
          : [];
        const names = new Map(actors.map((actor) => [actor.id, fullName(actor)]));
        return {
          today,
          total,
          page,
          pageSize,
          calendar,
          planHistory: recentChanges.map((change) => ({
            ...change,
            actorLabel: names.get(change.actorId) ?? null,
          })),
          staff: people.map((person) => ({
            id: person.id,
            label: fullName(person) ?? person.phone,
          })),
          orders: orders.map((order) => {
            const plan = order.fulfillmentPlan ? presentPlan(order.fulfillmentPlan) : null;
            const proposal =
              !plan && query.state !== 'history'
                ? this.suggestion(order, calendar, suppliers)
                : null;
            return {
              id: order.id,
              orderNumber: order.orderNumber,
              channel: order.channel,
              status: order.status,
              priority: order.shippingPriority,
              customer: order.socialCustomerName?.trim() || fullName(order.user),
              recipientName: order.shippingAddress?.recipientName ?? null,
              customerPhone: order.user.phone,
              createdAt: order.createdAt,
              items: order.items.map((item) => {
                const image = item.imageMedia ?? item.variant?.product.media[0]?.media;
                return {
                  id: item.id,
                  productName: item.productNameSnapshot,
                  quantity: item.quantity,
                  sizeLabel: item.sizeLabelSnapshot,
                  variantName: item.variantNameSnapshot,
                  imageUrl: image ? this.publicMediaUrl.resolve(image.storageKey) : null,
                };
              }),
              plan,
              proposal,
              late: query.state !== 'history' && plan !== null && plan.supplyDay < today,
            } satisfies OrderPlanningQueueDto['orders'][number];
          }),
        };
      },
      { isolationLevel: 'RepeatableRead' },
    );
  }

  async save(dto: SaveOrderPlansDto, actorId: string) {
    const entries = [...dto.entries].sort((a, b) => a.orderId.localeCompare(b.orderId));
    if (new Set(entries.map((entry) => entry.orderId)).size !== entries.length) {
      throw new BadRequestException('هر سفارش فقط یک‌بار در گروه انتخاب شود.');
    }
    const reason = dto.reason?.trim() || null;
    const today = asTehranDay(new Date());
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock_shared(1163087686, 21)`;
      for (const entry of entries) await lockOrderRowForUpdate(tx, entry.orderId);
      const orders = await tx.order.findMany({
        where: { id: { in: entries.map(({ orderId }) => orderId) }, AND: [activeOrder] },
        select: orderSelect,
      });
      if (orders.length !== entries.length)
        throw new ConflictException('یکی از سفارش‌ها برای برنامه‌ریزی فعال نیست.');
      const byId = new Map(orders.map((order) => [order.id, order]));
      const calendar = await this.calendar(tx);
      const suppliers = dto.mode === 'SUGGESTED' ? await this.suppliers(tx, orders) : new Map();
      const owners = [
        ...new Set(
          entries
            .flatMap((entry) => [entry.supplyOwnerId, entry.dispatchOwnerId])
            .filter((id): id is string => Boolean(id)),
        ),
      ];
      if (
        owners.length &&
        (await tx.user.count({ where: { ...orderOperationsStaff, id: { in: owners } } })) !==
          owners.length
      ) {
        throw new BadRequestException('مسئول انتخاب‌شده فعال یا دارای مجوز عملیات نیست.');
      }

      const changes = entries.map((entry) => {
        const order = byId.get(entry.orderId);
        if (!order) throw new NotFoundException('سفارش یافت نشد.');
        const before = order.fulfillmentPlan ? presentPlan(order.fulfillmentPlan) : null;
        const dispatchDay = entry.dispatchDay ?? null;
        const supplyOwnerId =
          entry.supplyOwnerId === undefined ? (before?.supplyOwnerId ?? null) : entry.supplyOwnerId;
        const dispatchOwnerId = dispatchDay
          ? entry.dispatchOwnerId === undefined
            ? (before?.dispatchOwnerId ?? null)
            : entry.dispatchOwnerId
          : null;
        const unchanged =
          before &&
          before.supplyDay === entry.supplyDay &&
          before.dispatchDay === dispatchDay &&
          before.supplyOwnerId === supplyOwnerId &&
          before.dispatchOwnerId === dispatchOwnerId;
        if (unchanged) return null;
        this.assertEntry(entry, today, before);
        if (entry.revision !== (before?.revision ?? 0))
          throw new ConflictException('برنامه تغییر کرده است. صفحه را تازه‌سازی کنید.');
        if (before && (!reason || reason.length < 3))
          throw new BadRequestException('دلیل تغییر برنامه لازم است.');
        if (dto.mode === 'SUGGESTED') {
          const suggestion = this.suggestion(order, calendar, suppliers);
          if (
            before ||
            !suggestion ||
            suggestion.supplyDay !== entry.supplyDay ||
            suggestion.dispatchDay !== dispatchDay
          ) {
            throw new ConflictException('پیشنهاد فعلی تغییر کرده است یا به تعیین دستی نیاز دارد.');
          }
        }
        const revision = (before?.revision ?? 0) + 1;
        return {
          before,
          after: {
            orderId: order.id,
            revision,
            supplyDay: entry.supplyDay,
            dispatchDay,
            supplyOwnerId,
            dispatchOwnerId,
          },
        };
      });

      for (const change of changes) {
        if (!change) continue;
        const { orderId, ...after } = change.after;
        const dates = {
          ...after,
          supplyDay: dateForDay(after.supplyDay),
          dispatchDay: after.dispatchDay ? dateForDay(after.dispatchDay) : null,
        };
        await tx.orderFulfillmentPlan.upsert({
          where: { orderId },
          update: dates,
          create: { orderId, ...dates },
        });
        await tx.orderFulfillmentPlanChange.create({
          data: {
            orderId,
            revision: after.revision,
            actorId,
            reason,
            mode: dto.mode,
            before: change.before ?? Prisma.DbNull,
            after,
          },
        });
      }
      return { changed: changes.filter(Boolean).length };
    });
  }

  private assertEntry(entry: OrderPlanEntryDto, today: string, previous: SavedPlanShape | null) {
    const dispatch = entry.dispatchDay;
    if (
      !isValidDay(entry.supplyDay) ||
      (entry.supplyDay < today && entry.supplyDay !== previous?.supplyDay) ||
      (dispatch && (!isValidDay(dispatch) || dispatch < entry.supplyDay))
    ) {
      throw new BadRequestException(
        'موعد تأمین باید از امروز به بعد و موعد ارسال هم‌زمان با تأمین یا پس از آن باشد.',
      );
    }
    if (!dispatch && entry.dispatchOwnerId)
      throw new BadRequestException('برای تعیین مسئول ارسال، موعد ارسال را وارد کنید.');
  }

  private async suppliers(tx: Prisma.TransactionClient, orders: PlanningOrder[]) {
    const ids = [
      ...new Set(
        orders
          .flatMap((order) => order.items.map((item) => item.supplierIdSnapshot))
          .filter((id): id is string => Boolean(id)),
      ),
    ];
    if (!ids.length) return new Map();
    const rows = await tx.supplier.findMany({
      where: { id: { in: ids }, deletedAt: null },
      select: {
        id: true,
        preparationDays: true,
        workingDays: true,
        pausedUntil: true,
        isActive: true,
      },
    });
    return new Map(rows.map((supplier) => [supplier.id, supplier]));
  }

  private suggestion(
    order: PlanningOrder,
    calendar: PlanningCalendar,
    suppliers: Awaited<ReturnType<OrderPlanningService['suppliers']>>,
  ) {
    const deposit = order.channel === 'WEBSITE' ? null : order.payment?.attempts[0]?.verifiedAt;
    const anchor = deposit ?? order.paidAt;
    return anchor ? suggestOrderPlan(asTehranDay(anchor), calendar, order.items, suppliers) : null;
  }
}

function fullName(person: { firstName: string | null; lastName: string | null }) {
  return [person.firstName, person.lastName].filter(Boolean).join(' ') || null;
}

function presentPlan(plan: SavedPlan) {
  return {
    revision: plan.revision,
    supplyDay: civilDay(plan.supplyDay),
    dispatchDay: plan.dispatchDay ? civilDay(plan.dispatchDay) : null,
    supplyOwnerId: plan.supplyOwnerId,
    dispatchOwnerId: plan.dispatchOwnerId,
  };
}

type SavedPlanShape = ReturnType<typeof presentPlan>;
