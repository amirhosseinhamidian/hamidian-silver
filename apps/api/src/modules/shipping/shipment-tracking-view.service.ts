import { BadRequestException, Injectable } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import { toAsciiDigits } from '../auth/phone-normalizer';
import { socialOrderChannels } from '../orders/order-channel';
import { asTehranDay, isValidDay } from '../orders/order-planning-calendar';
import type {
  ShipmentTrackingQueryDto,
  ShipmentTrackingRowDto,
  ShipmentTrackingViewDto,
} from './dto/shipment-tracking-view.dto';

const pageSize = 30;
const transit = Prisma.sql`status IN ('HANDED_OVER', 'IN_TRANSIT')`;
const active = Prisma.sql`status NOT IN ('DELIVERED', 'CANCELLED')`;
const scopes: Record<NonNullable<ShipmentTrackingQueryDto['state']>, Prisma.Sql> = {
  active,
  'in-transit': transit,
  'follow-up': Prisma.sql`"needsFollowUp"`,
  late: Prisma.sql`late`,
  history: Prisma.sql`status IN ('DELIVERED', 'CANCELLED')`,
  delivered: Prisma.sql`status = 'DELIVERED'`,
};

@Injectable()
export class ShipmentTrackingViewService {
  constructor(private readonly prisma: PrismaService) {}

  async list(query: ShipmentTrackingQueryDto): Promise<ShipmentTrackingViewDto> {
    const { from, to } = query;
    if ((from && !isValidDay(from)) || (to && !isValidDay(to)) || (from && to && from > to))
      throw new BadRequestException('بازه تاریخ ارسال معتبر نیست.');

    const filters = [
      Prisma.sql`(
      s."shippedAt" IS NOT NULL
      OR s.status IN ('HANDED_OVER', 'IN_TRANSIT', 'DELIVERED')
      OR o.status IN ('SHIPPED', 'DELIVERED')
    )`,
    ];
    if (from)
      filters.push(
        Prisma.sql`s."shippedAt" >= (${from}::date::timestamp AT TIME ZONE 'Asia/Tehran')`,
      );
    if (to)
      filters.push(
        Prisma.sql`s."shippedAt" < ((${to}::date + 1)::timestamp AT TIME ZONE 'Asia/Tehran')`,
      );
    if (query.method) filters.push(Prisma.sql`s."deliveryTypeSnapshot" = ${query.method}`);
    if (query.channel === 'SOCIAL')
      filters.push(Prisma.sql`o.channel::text IN (${Prisma.join(socialOrderChannels)})`);
    else if (query.channel) filters.push(Prisma.sql`o.channel::text = ${query.channel}`);
    if (query.owner) filters.push(Prisma.sql`p."dispatchOwnerId" = ${query.owner}::uuid`);
    for (const term of toAsciiDigits(query.q?.trim() ?? '')
      .split(/\s+/)
      .filter(Boolean)) {
      const contains = '%' + term.replace(/[\\%_]/g, '\\$&') + '%';
      filters.push(
        Prisma.sql`(o."orderNumber" ILIKE ${contains} OR s."trackingCode" ILIKE ${contains})`,
      );
    }
    const today = asTehranDay(new Date());
    const base = Prisma.sql`
      WITH shipment_facts AS (
        SELECT
          o.id AS "orderId", o."orderNumber", o.channel::text AS channel,
          COALESCE(o."socialCustomerName", NULLIF(btrim(concat_ws(' ', u."firstName", u."lastName")), '')) AS customer,
          CASE
            WHEN s.status = 'CANCELLED' OR o.status IN ('CANCELLED', 'EXPIRED') THEN 'CANCELLED'
            WHEN s.status = 'DELIVERED' OR o.status = 'DELIVERED' THEN 'DELIVERED'
            ELSE s.status::text
          END AS status,
          COALESCE(
            s."carrierNameSnapshot", o."shippingCarrierNameSnapshot", s."providerServiceName",
            CASE LOWER(s.provider) WHEN 'postex' THEN 'پستکس' WHEN 'manual' THEN 'ارسال فروشگاه' ELSE s.provider END
          ) AS method,
          NULLIF(btrim(s."trackingCode"), '') AS "trackingCode",
          s."shippedAt", COALESCE(s."deliveredAt", o."deliveredAt") AS "deliveredAt",
          s."lastTrackingSyncAt", p."dispatchOwnerId" AS "ownerId",
          CASE WHEN s."estimatedDeliveryDays" >= 0
            THEN (s."shippedAt" AT TIME ZONE 'Asia/Tehran')::date + s."estimatedDeliveryDays"
          END AS expected
        FROM shipments s
        JOIN orders o ON o.id = s."orderId"
        JOIN users u ON u.id = o."userId"
        LEFT JOIN order_fulfillment_plans p ON p."orderId" = o.id
        WHERE ${Prisma.join(filters, ' AND ')}
      ), timed AS (
        SELECT *, (${active} AND COALESCE(expected < ${today}::date, false)) AS late
        FROM shipment_facts
      ), tracking AS (
        SELECT *, (late OR status IN ('FAILED', 'PENDING', 'READY')) AS "needsFollowUp"
        FROM timed
      )
    `;
    const scope = scopes[query.state ?? 'active'];
    return this.prisma.$transaction(
      async (tx) => {
        const [counts] = await tx.$queryRaw<
          Array<ShipmentTrackingViewDto['stats'] & { total: number }>
        >(Prisma.sql`
          ${base}
          SELECT
            COUNT(*) FILTER (WHERE ${scope})::int AS total,
            COUNT(*) FILTER (WHERE ${transit})::int AS "inTransit",
            COUNT(*) FILTER (WHERE "needsFollowUp")::int AS "followUp",
            COUNT(*) FILTER (WHERE late)::int AS late,
            COUNT(*) FILTER (WHERE status = 'DELIVERED')::int AS delivered
          FROM tracking
        `);
        const { total, ...stats } = counts;
        const page = Math.min(query.page ?? 1, Math.max(1, Math.ceil(total / pageSize)));
        const history = query.state === 'history' || query.state === 'delivered';
        const shipments = total
          ? await tx.$queryRaw<ShipmentTrackingRowDto[]>(Prisma.sql`
        ${base}
        SELECT "orderId", "orderNumber", channel, customer, status, method, "trackingCode",
          "shippedAt", "deliveredAt", to_char(expected, 'YYYY-MM-DD') AS "expectedDay",
          "lastTrackingSyncAt", late, "needsFollowUp"
        FROM tracking WHERE ${scope}
        ORDER BY ${history ? Prisma.sql`"deliveredAt" DESC NULLS LAST` : Prisma.sql`"needsFollowUp" DESC`},
          "shippedAt" DESC NULLS LAST, "orderId" ASC
        LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}
      `)
          : [];
        const staff = await tx.$queryRaw<ShipmentTrackingViewDto['staff']>(Prisma.sql`
        SELECT u.id, COALESCE(NULLIF(btrim(concat_ws(' ', u."firstName", u."lastName")), ''), u.phone) AS label
        FROM users u
        WHERE EXISTS (SELECT 1 FROM order_fulfillment_plans p WHERE p."dispatchOwnerId" = u.id)
        ORDER BY label, u.id
      `);
        return { total, page, pageSize, stats, shipments, staff };
      },
      { isolationLevel: 'RepeatableRead' },
    );
  }
}
