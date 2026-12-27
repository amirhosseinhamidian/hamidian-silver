import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { lockOrderRowForUpdate } from '../../common/order-row-lock';
import type { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import { toAsciiDigits } from '../auth/phone-normalizer';
import type { AuthenticatedPrincipal } from '../authorization/authorization.types';
import { PERMISSION_CODES } from '../authorization/rbac.constants';
import { PublicMediaUrlService } from '../catalog/public-media-url.service';
import type {
  CompletionRowDto,
  ConfirmOrderSupplyDto,
  OrderCompletionQueryDto,
  OrderCompletionQueueDto,
  OrderSupplyReferenceDto,
  ReportOrderSupplyIssueDto,
} from './dto/order-completion.dto';
import { isSocialOrderChannel, socialOrderChannels } from './order-channel';
import { ORDER_ITEM_PRODUCT_PRESENTATION_SELECT } from './order-item-presentation';
import { asTehranDay, civilDay, dateForDay, isValidDay } from './order-planning-calendar';
import {
  orderOperationsStaff,
  settledOrdersAwaitingFulfillment as paid,
  socialOrderWithDeposit,
  verifiedOrderDeposit,
} from './order-supply-evidence';

const pageSize = 20;
const auditResource = 'order_supply';
const active: Prisma.OrderWhereInput = { OR: [paid, socialOrderWithDeposit] };
const closed: Prisma.OrderWhereInput = {
  status: { in: ['SHIPPED', 'DELIVERED', 'CANCELLED', 'EXPIRED'] },
  OR: [
    { status: { in: ['SHIPPED', 'DELIVERED'] } },
    { paidAt: { not: null } },
    { supplyRevision: { gt: 0 } },
    { fulfillmentPlan: { isNot: null } },
    { payment: { is: { attempts: { some: verifiedOrderDeposit } } } },
  ],
};
const readyForDispatch: Prisma.OrderWhereInput = {
  AND: [
    paid,
    { supplyCompletedAt: { not: null } },
    { OR: [{ platingTotalToman: 0 }, { platingFulfillment: { is: { status: 'COMPLETED' } } }] },
    {
      OR: [
        { shipment: { is: null } },
        { shipment: { is: { status: 'READY', providerShipmentId: { not: null } } } },
      ],
    },
  ],
};
const select = {
  id: true,
  orderNumber: true,
  channel: true,
  status: true,
  shippingPriority: true,
  socialCustomerName: true,
  user: { select: { firstName: true, lastName: true } },
  supplyCompletedAt: true,
  supplyCompletedById: true,
  supplyRevision: true,
  supplyIssueReason: true,
  supplyIssueFollowUpDay: true,
  platingTotalToman: true,
  platingFulfillment: { select: { status: true } },
  payment: {
    select: {
      status: true,
      attempts: { where: verifiedOrderDeposit, take: 1, select: { id: true } },
    },
  },
  fulfillmentPlan: {
    select: { supplyDay: true, dispatchDay: true, supplyOwnerId: true, dispatchOwnerId: true },
  },
  shipment: {
    select: { status: true, shippedAt: true, providerShipmentId: true, providerServiceName: true },
  },
  shippingCarrierNameSnapshot: true,
  items: { where: { removedAt: null }, select: { quantity: true } },
} satisfies Prisma.OrderSelect;
type CompletionOrder = Prisma.OrderGetPayload<{ select: typeof select }>;
const queueSelect = {
  ...select,
  customerSmsEnabled: true,
  shippingDeliveryTypeSnapshot: true,
  shipment: { select: { ...select.shipment.select, deliveryTypeSnapshot: true } },
  user: { select: { ...select.user.select, phone: true } },
  shippingAddress: { select: { recipientName: true, phone: true } },
  items: {
    ...select.items,
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    select: {
      ...select.items.select,
      id: true,
      source: true,
      productNameSnapshot: true,
      sizeLabelSnapshot: true,
      variantNameSnapshot: true,
      imageMedia: { select: { storageKey: true } },
      variant: {
        select: { product: { select: { media: ORDER_ITEM_PRODUCT_PRESENTATION_SELECT.media } } },
      },
    },
  },
} satisfies Prisma.OrderSelect;
type CompletionQueueOrder = Prisma.OrderGetPayload<{ select: typeof queueSelect }>;

function funding(order: CompletionOrder): CompletionRowDto['funding'] {
  if (
    (order.status === 'PAID' || order.status === 'PROCESSING') &&
    order.payment?.status === 'PAID'
  )
    return 'settled';
  if (
    order.status === 'PENDING_PAYMENT' &&
    isSocialOrderChannel(order.channel) &&
    (order.payment?.status === 'PENDING' || order.payment?.status === 'AWAITING_REVIEW') &&
    order.payment.attempts.length
  )
    return 'deposit';
  return 'blocked';
}

function displayName(user: { firstName: string | null; lastName: string | null }) {
  return [user.firstName, user.lastName].filter(Boolean).join(' ') || null;
}

function dispatchAction(
  order: CompletionOrder,
  payment: CompletionRowDto['funding'],
): CompletionRowDto['dispatch'] {
  if (!order.supplyCompletedAt || payment !== 'settled') return 'blocked';
  if (order.platingTotalToman > 0 && order.platingFulfillment?.status !== 'COMPLETED')
    return 'plating';
  if (!order.shipment) return 'manual';
  if (order.shipment.status === 'READY' && order.shipment.providerShipmentId) return 'ready';
  return 'existing';
}

@Injectable()
export class OrderCompletionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly publicMediaUrl: PublicMediaUrlService,
  ) {}

  async list(query: OrderCompletionQueryDto): Promise<OrderCompletionQueueDto> {
    const today = asTehranDay(new Date());
    const date = dateForDay(today);
    const history = query.state === 'history';
    const filters: Prisma.OrderWhereInput[] = [history ? closed : active];
    if (query.orderId) filters.push({ id: query.orderId });
    if (query.channel)
      filters.push({
        channel: query.channel === 'SOCIAL' ? { in: [...socialOrderChannels] } : query.channel,
      });

    const perStage = (
      supply: Prisma.OrderWhereInput,
      dispatch: Prisma.OrderWhereInput,
    ): Prisma.OrderWhereInput => ({
      OR: [
        { AND: [{ supplyCompletedAt: null }, supply] },
        { AND: [{ supplyCompletedAt: { not: null } }, dispatch] },
      ],
    });
    const due = (value: Date | Prisma.DateTimeFilter): Prisma.OrderWhereInput =>
      perStage(
        { fulfillmentPlan: { is: { supplyDay: value } } },
        { fulfillmentPlan: { is: { dispatchDay: value } } },
      );
    const late = due({ lt: date });
    const dueToday = due(date);
    const future = due({ gt: date });
    const missingDue = perStage(
      { fulfillmentPlan: { is: null } },
      {
        OR: [{ fulfillmentPlan: { is: null } }, { fulfillmentPlan: { is: { dispatchDay: null } } }],
      },
    );
    const normal: Prisma.OrderWhereInput = { shippingPriority: 'NORMAL' };
    const urgent: Prisma.OrderWhereInput = { shippingPriority: 'URGENT' };
    if (query.owner)
      filters.push(
        perStage(
          { fulfillmentPlan: { is: { supplyOwnerId: query.owner } } },
          { fulfillmentPlan: { is: { dispatchOwnerId: query.owner } } },
        ),
      );
    for (const term of toAsciiDigits(query.q?.trim() ?? '')
      .split(/\s+/)
      .filter(Boolean)) {
      const contains = { contains: term.replace(/[\\%_]/g, '\\$&'), mode: 'insensitive' as const };
      filters.push({
        OR: [
          { orderNumber: contains },
          { socialCustomerName: contains },
          { user: { is: { OR: [{ firstName: contains }, { lastName: contains }] } } },
        ],
      });
    }

    const summaries = [active, ...filters.slice(1)];
    if (!history && query.view === 'supply') filters.push({ supplyCompletedAt: null });
    if (!history && query.view === 'dispatch') filters.push({ supplyCompletedAt: { not: null } });
    if (query.state === 'today') filters.push(dueToday);
    if (query.state === 'late') filters.push(late);
    if (query.state === 'urgent') filters.push(urgent);
    if (query.state === 'future') filters.push(future);
    if (query.state === 'unplanned') filters.push(missingDue);
    if (query.state === 'ready') filters.push(readyForDispatch);

    const buckets: Prisma.OrderWhereInput[] = history
      ? [{}]
      : [
          late,
          { AND: [urgent, { OR: [due({ gte: date }), missingDue] }] },
          { AND: [normal, dueToday] },
          { AND: [normal, { OR: [future, missingDue] }] },
        ];
    const queues = buckets.map((bucket) => ({ AND: [...filters, bucket] }));
    return this.prisma.$transaction(
      async (tx) => {
        // Compiling the queue's repeated relation filters can exhaust the read transaction.
        await tx.$executeRaw`SET LOCAL jit = off`;
        const countActive = (where: Prisma.OrderWhereInput) =>
          tx.order.count({ where: { AND: [...summaries, where] } });
        const stats = {
          supplyToday: await countActive({
            supplyCompletedAt: null,
            fulfillmentPlan: { is: { supplyDay: date } },
          }),
          late: await countActive(late),
          urgent: await countActive(urgent),
          ready: await countActive(readyForDispatch),
        };
        const counts = [];
        for (const where of queues) counts.push(await tx.order.count({ where }));
        const total = counts.reduce((sum, count) => sum + count, 0);
        const page = Math.min(query.page ?? 1, Math.max(1, Math.ceil(total / pageSize)));
        let skip = (page - 1) * pageSize;
        const rows: CompletionQueueOrder[] = [];
        for (const [index, where] of queues.entries()) {
          if (skip >= counts[index]) {
            skip -= counts[index];
            continue;
          }
          rows.push(
            ...(await tx.order.findMany({
              where,
              skip,
              take: pageSize - rows.length,
              select: queueSelect,
              orderBy: history
                ? [{ updatedAt: 'desc' }, { id: 'asc' }]
                : [{ createdAt: 'asc' }, { id: 'asc' }],
            })),
          );
          skip = 0;
          if (rows.length === pageSize) break;
        }
        const people = await tx.user.findMany({
          where: {
            OR: [
              orderOperationsStaff,
              {
                id: {
                  in: rows.flatMap(({ supplyCompletedById }) =>
                    supplyCompletedById ? [supplyCompletedById] : [],
                  ),
                },
              },
            ],
          },
          select: { id: true, firstName: true, lastName: true, phone: true },
          orderBy: [{ firstName: 'asc' }, { lastName: 'asc' }, { id: 'asc' }],
        });
        const staff = people.map((actor) => ({
          id: actor.id,
          label: displayName(actor) ?? actor.phone,
        }));
        const names = new Map(staff.map((actor) => [actor.id, actor.label]));
        const audit =
          query.orderId && rows.length
            ? await tx.auditLog.findMany({
                where: { resource: auditResource, resourceId: query.orderId },
                select: {
                  action: true,
                  createdAt: true,
                  metadata: true,
                  actor: { select: { firstName: true, lastName: true, phone: true } },
                },
                orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
                take: 20,
              })
            : [];
        return {
          today,
          total,
          page,
          pageSize,
          staff,
          stats,
          orders: rows.map((order) => {
            const plan = order.fulfillmentPlan;
            const deadline = order.supplyCompletedAt ? plan?.dispatchDay : plan?.supplyDay;
            const dueDay = deadline ? civilDay(deadline) : null;
            const payment = funding(order);
            return {
              orderId: order.id,
              revision: order.supplyRevision,
              orderNumber: order.orderNumber,
              channel: order.channel,
              customer: order.socialCustomerName?.trim() || displayName(order.user)?.trim() || null,
              recipientName: order.shippingAddress?.recipientName ?? null,
              customerPhone: order.user.phone.trim() || order.shippingAddress?.phone || null,
              customerSmsEnabled: order.customerSmsEnabled,
              itemCount: order.items.reduce((quantity, item) => quantity + item.quantity, 0),
              items: order.items.map((item) => {
                const image =
                  item.imageMedia ??
                  (item.source === 'CATALOG' ? item.variant?.product.media[0]?.media : null);
                return {
                  id: item.id,
                  productName: item.productNameSnapshot,
                  quantity: item.quantity,
                  sizeLabel: item.sizeLabelSnapshot,
                  variantName: item.variantNameSnapshot,
                  imageUrl: image ? this.publicMediaUrl.resolve(image.storageKey) : null,
                };
              }),
              status: order.status,
              funding: payment,
              urgent: order.shippingPriority === 'URGENT',
              late: !history && dueDay !== null && dueDay < today,
              dueDay,
              ownerId:
                (order.supplyCompletedAt ? plan?.dispatchOwnerId : plan?.supplyOwnerId) ?? null,
              suppliedAt: order.supplyCompletedAt,
              suppliedBy: order.supplyCompletedById
                ? (names.get(order.supplyCompletedById) ?? null)
                : null,
              issueReason: order.supplyIssueReason,
              followUpDay: order.supplyIssueFollowUpDay
                ? civilDay(order.supplyIssueFollowUpDay)
                : null,
              dispatch: history ? 'blocked' : dispatchAction(order, payment),
              carrierName: order.shipment?.providerServiceName ?? order.shippingCarrierNameSnapshot,
              deliveryType:
                (order.shipment?.deliveryTypeSnapshot ?? order.shippingDeliveryTypeSnapshot) ===
                'COURIER'
                  ? 'COURIER'
                  : 'POST',
              shippedAt: order.shipment?.shippedAt ?? null,
            };
          }),
          history: audit.map(({ action, createdAt, actor, metadata }) => {
            const fields =
              metadata && typeof metadata === 'object' && !Array.isArray(metadata) ? metadata : {};
            return {
              action,
              createdAt,
              actorLabel: displayName(actor) ?? actor.phone,
              reason: typeof fields.reason === 'string' ? fields.reason : null,
              followUpDay: typeof fields.followUpDay === 'string' ? fields.followUpDay : null,
            };
          }),
        };
      },
      { isolationLevel: 'RepeatableRead' },
    );
  }

  async confirm(dto: ConfirmOrderSupplyDto, principal: AuthenticatedPrincipal) {
    const note = dto.note?.trim();
    const entries = [...dto.entries].sort((a, b) => a.orderId.localeCompare(b.orderId));
    if (new Set(entries.map(({ orderId }) => orderId)).size !== entries.length)
      throw new BadRequestException('هر سفارش فقط یک‌بار در گروه انتخاب شود.');
    return this.prisma.$transaction(async (tx) => {
      for (const { orderId } of entries) await lockOrderRowForUpdate(tx, orderId);
      const rows = await tx.order.findMany({
        where: { id: { in: entries.map(({ orderId }) => orderId) } },
        select,
      });
      const byId = new Map(rows.map((order) => [order.id, order]));
      const pending = entries.filter((entry) => {
        const order = byId.get(entry.orderId);
        this.assertActive(order, principal, dto.approveDeposit === true);
        if (order.supplyCompletedAt && order.supplyRevision === entry.revision + 1) return false;
        this.assertRevision(order, entry);
        return !order.supplyCompletedAt;
      });
      const now = new Date();
      for (const { orderId } of pending) {
        const order = byId.get(orderId)!;
        await tx.order.update({
          where: { id: orderId },
          data: {
            supplyCompletedAt: now,
            supplyCompletedById: principal.userId,
            supplyIssueReason: null,
            supplyIssueFollowUpDay: null,
            supplyRevision: { increment: 1 },
          },
        });
        await this.audit(tx, order, principal.userId, 'ORDER_SUPPLIED', {
          funding: funding(order),
          resolvedIssue: order.supplyIssueReason,
          ...(note && { reason: note }),
        });
      }
      return { changed: pending.length };
    });
  }

  async issue(dto: ReportOrderSupplyIssueDto, principal: AuthenticatedPrincipal) {
    const reason = dto.reason.trim();
    if (
      reason.length < 3 ||
      !isValidDay(dto.followUpDay) ||
      dto.followUpDay < asTehranDay(new Date())
    )
      throw new BadRequestException('دلیل و تاریخ پیگیری معتبر از امروز به بعد لازم است.');
    return this.prisma.$transaction(async (tx) => {
      await lockOrderRowForUpdate(tx, dto.orderId);
      const order = await tx.order.findUnique({ where: { id: dto.orderId }, select });
      this.assertActive(order, principal, true);
      if (order.supplyCompletedAt)
        throw new ConflictException('تأمین این سفارش قبلاً ثبت شده است.');
      if (
        order.supplyIssueReason === reason &&
        order.supplyIssueFollowUpDay &&
        civilDay(order.supplyIssueFollowUpDay) === dto.followUpDay
      )
        return { changed: 0 };
      this.assertRevision(order, dto);
      await tx.order.update({
        where: { id: order.id },
        data: {
          supplyIssueReason: reason,
          supplyIssueFollowUpDay: dateForDay(dto.followUpDay),
          supplyRevision: { increment: 1 },
        },
      });
      await this.audit(tx, order, principal.userId, 'ORDER_SUPPLY_ISSUE', {
        reason,
        followUpDay: dto.followUpDay,
      });
      return { changed: 1 };
    });
  }

  private assertActive(
    order: CompletionOrder | undefined | null,
    principal: AuthenticatedPrincipal,
    approveDeposit: boolean,
  ): asserts order is CompletionOrder {
    const state = order ? funding(order) : 'blocked';
    if (!order || state === 'blocked')
      throw new ConflictException('سفارش تسویه‌شده یا دارای بیعانهٔ معتبر نیست یا بسته شده است.');
    if (
      state === 'deposit' &&
      !principal.permissionCodes.includes(PERMISSION_CODES.ORDERS_SOCIAL_WRITE)
    )
      throw new ForbiddenException(
        'تأیید عملیات سفارش بیعانه‌ای به مجوز ثبت سفارش سوشال نیاز دارد.',
      );
    if (state === 'deposit' && !approveDeposit)
      throw new BadRequestException('تأمین سفارش بیعانه‌ای به تأیید صریح نیاز دارد.');
  }

  private assertRevision(order: CompletionOrder, entry: OrderSupplyReferenceDto) {
    if (order.supplyRevision !== entry.revision)
      throw new ConflictException('اطلاعات تأمین تغییر کرده است. صفحه را تازه‌سازی کنید.');
  }

  private audit(
    tx: Prisma.TransactionClient,
    order: CompletionOrder,
    actorUserId: string,
    action: string,
    metadata: Prisma.InputJsonObject,
  ) {
    return tx.auditLog.create({
      data: {
        actorUserId,
        action,
        resource: auditResource,
        resourceId: order.id,
        title: action === 'ORDER_SUPPLIED' ? 'تأمین کامل سفارش' : 'ثبت اختلال تأمین',
        operationType: 'UPDATE',
        entityName: order.orderNumber,
        method: 'PATCH',
        path:
          '/api/v1/operations/orders/completion/' +
          (action === 'ORDER_SUPPLIED' ? 'supply' : 'issue'),
        outcome: 'SUCCESS',
        statusCode: 200,
        durationMs: 0,
        metadata,
      },
    });
  }
}
