import { Injectable } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import type { GiftPerformanceDto, GiftPerformanceQueryDto } from './dto/gift-performance.dto';
import { RevenueEventKind as Kind } from './dto/growth-revenue.dto';
import { growthRevenueEvents } from './growth-revenue-events';
import { growthRevenuePeriod } from './growth-revenue.service';

const salesKinds = [
  Kind.PURCHASE_CONFIRMED,
  Kind.CANCELLATION,
  Kind.RETURN_RECEIVED,
  Kind.REFUND_ADJUSTMENT,
];
const clickWindow = Prisma.sql`INTERVAL '30 minutes'`;
const deliveryTolerance = Prisma.sql`INTERVAL '5 minutes'`;

function breakdown(dimension: GiftPerformanceQueryDto['dimension']) {
  if (dimension === 'category' || dimension === 'style') {
    const key = dimension === 'category' ? 'categoryIds' : 'styles';
    return Prisma.sql`
      SELECT event."visitId", selection.value
      FROM gift_events event
      CROSS JOIN LATERAL jsonb_array_elements_text(event.gift -> ${key}::text) AS selection(value)
      WHERE event.stage = 'gift_results'
    `;
  }
  const key = dimension ?? 'entrySource';
  const stage = key === 'entrySource' || key === 'preset' ? 'gift_entry' : 'gift_results';
  return Prisma.sql`
    SELECT "visitId", gift ->> ${key}::text AS value
    FROM gift_events WHERE stage = ${stage}
  `;
}

@Injectable()
export class GiftPerformanceService {
  constructor(private readonly prisma: PrismaService) {}

  async read({
    from,
    to,
    entrySource,
    device,
    dimension,
    page = 1,
    limit = 25,
  }: GiftPerformanceQueryDto): Promise<GiftPerformanceDto> {
    const period = growthRevenuePeriod({ from, to });
    const entry = entrySource
      ? Prisma.sql`AND event.gift ->> 'entrySource' = ${entrySource}`
      : Prisma.empty;
    const deviceMatch = device ? Prisma.sql`AND event.device = ${device}` : Prisma.empty;
    const matchedSource = entrySource
      ? Prisma.sql`AND selected.entry_source = ${entrySource}`
      : Prisma.empty;
    const matchedDevice = device ? Prisma.sql`AND selected.device = ${device}` : Prisma.empty;
    const [result] = await this.prisma.$queryRaw<
      Pick<GiftPerformanceDto, 'counts' | 'steps' | 'items' | 'total'>[]
    >(Prisma.sql`
      ${growthRevenueEvents({ from, to })},
      gift_events AS (
        SELECT event.id, event."visitId", event.stage, event.gift, COALESCE(event."occurredAt", event."recordedAt") AS occurred,
          event."productSlugs"
        FROM growth_funnel_events event CROSS JOIN report_period
        WHERE event.gift IS NOT NULL
          AND event."recordedAt" >= report_period.starts_at
          AND event."recordedAt" < report_period.ends_before + ${deliveryTolerance}
          AND COALESCE(event."occurredAt", event."recordedAt") >= report_period.starts_at
          AND COALESCE(event."occurredAt", event."recordedAt") < report_period.ends_before
          ${entry} ${deviceMatch}
      ),
      linked_actions AS (
        SELECT DISTINCT click."visitId", event.stage
        FROM gift_events click JOIN growth_funnel_events event ON event."visitId" = click."visitId"
        CROSS JOIN report_period
        WHERE click.stage = 'select_item'
          AND event.stage IN ('view_item', 'add_to_cart', 'begin_checkout')
          AND event."recordedAt" >= click.occurred
          AND event."recordedAt" < click.occurred + ${clickWindow} + ${deliveryTolerance}
          AND COALESCE(event."occurredAt", event."recordedAt") >= click.occurred
          AND COALESCE(event."occurredAt", event."recordedAt") < report_period.ends_before
          AND COALESCE(event."occurredAt", event."recordedAt") < click.occurred + ${clickWindow}
          AND event."productSlugs" && click."productSlugs"
      ),
      financial_events AS (
        SELECT activity.kind, activity."amountToman"
        FROM attributed activity JOIN "orders" orders ON orders.id = activity."orderId"
        JOIN LATERAL (
          SELECT event.gift ->> 'entrySource' AS entry_source, event.device
          FROM growth_funnel_events event
          WHERE event."visitId" = orders."giftFinderVisitId"
            AND event.stage = 'select_item' AND event.gift IS NOT NULL
            AND event."recordedAt" BETWEEN orders."createdAt" - ${clickWindow} AND orders."createdAt" + ${deliveryTolerance}
            AND COALESCE(event."occurredAt", event."recordedAt") BETWEEN orders."createdAt" - ${clickWindow} AND orders."createdAt"
            AND EXISTS (
              SELECT 1 FROM "order_items" item
              JOIN "product_variants" variant ON variant.id = item."variantId"
              WHERE item."orderId" = orders.id AND item."removedAt" IS NULL AND variant."productId" = (event.gift ->> 'selectedProductId')::uuid
            )
          ORDER BY COALESCE(event."occurredAt", event."recordedAt") DESC, event.id DESC LIMIT 1
        ) selected ON TRUE
        WHERE activity.kind IN (${Prisma.join(salesKinds)}) ${matchedSource} ${matchedDevice}
      ),
      finance AS (
        SELECT COUNT(*) FILTER (WHERE kind = ${Kind.PURCHASE_CONFIRMED}) AS confirmed,
          COUNT(*) FILTER (WHERE kind = ${Kind.CANCELLATION}) AS cancelled,
          COUNT(*) FILTER (WHERE kind = ${Kind.RETURN_RECEIVED}) AS returned,
          COALESCE(SUM("amountToman") FILTER (WHERE kind = ${Kind.PURCHASE_CONFIRMED}), 0) AS collected,
          COALESCE(SUM("amountToman") FILTER (WHERE kind = ${Kind.REFUND_ADJUSTMENT}), 0) AS refunded
        FROM financial_events
      ),
      step_visits AS (
        SELECT event."visitId", (event.gift ->> 'step')::int AS step,
          bool_or(event.stage = 'gift_step_view') AS viewed,
          bool_or(event.stage = 'gift_step_done') AS completed
        FROM gift_events event WHERE event.stage IN ('gift_step_view', 'gift_step_done')
        GROUP BY event."visitId", event.gift ->> 'step'
      ),
      step_counts AS (
        SELECT steps.step, COUNT(visit."visitId") FILTER (WHERE visit.viewed) AS viewed,
          COUNT(visit."visitId") FILTER (WHERE visit.viewed AND visit.completed) AS completed
        FROM generate_series(1, 3) AS steps(step) LEFT JOIN step_visits visit USING (step)
        GROUP BY steps.step
      ),
      groups AS (
        SELECT value, COUNT(DISTINCT "visitId") AS visits
        FROM (${breakdown(dimension)}) grouped_events
        WHERE value IS NOT NULL GROUP BY value
      ),
      page_items AS (
        SELECT * FROM groups ORDER BY visits DESC, value LIMIT ${limit} OFFSET ${(page - 1) * limit}
      )
      SELECT (
        SELECT jsonb_build_object(
          'views', COUNT(*) FILTER (WHERE stage = 'gift_entry_view'),
          'entryClicks', COUNT(*) FILTER (WHERE stage = 'gift_entry_click'),
          'entries', COUNT(*) FILTER (WHERE stage = 'gift_entry'),
          'visits', COUNT(DISTINCT "visitId") FILTER (WHERE stage = 'gift_entry'),
          'startedVisits', COUNT(DISTINCT "visitId") FILTER (WHERE stage = 'gift_start'),
          'resultVisits', COUNT(DISTINCT "visitId") FILTER (WHERE stage = 'gift_results'),
          'emptyVisits', COUNT(DISTINCT "visitId") FILTER (WHERE stage = 'gift_results' AND gift ->> 'empty' = 'true'),
          'editedVisits', COUNT(DISTINCT "visitId") FILTER (WHERE stage = 'gift_edit'),
          'productClicks', COUNT(*) FILTER (WHERE stage = 'select_item'),
          'productVisits', COUNT(DISTINCT "visitId") FILTER (WHERE stage = 'select_item'),
          'productViewVisits', (SELECT COUNT(*) FROM linked_actions WHERE stage = 'view_item'),
          'cartVisits', (SELECT COUNT(*) FROM linked_actions WHERE stage = 'add_to_cart'),
          'checkoutVisits', (SELECT COUNT(*) FROM linked_actions WHERE stage = 'begin_checkout'),
          'confirmedOrders', (SELECT confirmed FROM finance),
          'cancelledOrders', (SELECT cancelled FROM finance),
          'receivedReturns', (SELECT returned FROM finance),
          'collectedToman', (SELECT collected FROM finance),
          'refundedToman', (SELECT refunded FROM finance),
          'netToman', (SELECT collected - refunded FROM finance)
        ) FROM gift_events
      ) AS counts,
      (SELECT jsonb_agg(step_counts ORDER BY step) FROM step_counts) AS steps,
      COALESCE((SELECT jsonb_agg(page_items ORDER BY visits DESC, value) FROM page_items), '[]'::jsonb) AS items,
      (SELECT COUNT(*)::int FROM groups) AS total
    `);
    return { ...result, period, page, limit };
  }
}
