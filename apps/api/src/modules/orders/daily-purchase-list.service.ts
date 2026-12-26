import { BadRequestException, Injectable } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import { toAsciiDigits } from '../auth/phone-normalizer';
import { PublicMediaUrlService } from '../catalog/public-media-url.service';
import type { DailyPurchaseListDto, DailyPurchaseQueryDto } from './dto/daily-purchase-list.dto';
import { ORDER_ITEM_PRODUCT_PRESENTATION_SELECT } from './order-item-presentation';
import { asTehranDay, civilDay, dateForDay, isValidDay } from './order-planning-calendar';
import { settledOrdersAwaitingFulfillment } from './order-supply-evidence';

const unassigned = 'unassigned';
const select = {
  id: true,
  variantId: true,
  productNameSnapshot: true,
  variantNameSnapshot: true,
  sizeLabelSnapshot: true,
  platingType: true,
  quantity: true,
  supplierIdSnapshot: true,
  supplierNameSnapshot: true,
  imageMedia: { select: { storageKey: true, mimeType: true, deletedAt: true } },
  variant: { select: { product: { select: ORDER_ITEM_PRODUCT_PRESENTATION_SELECT } } },
  order: {
    select: {
      id: true,
      orderNumber: true,
      shippingPriority: true,
      fulfillmentPlan: { select: { supplyDay: true } },
    },
  },
} satisfies Prisma.OrderItemSelect;

type PurchaseGroup = DailyPurchaseListDto['groups'][number];
type PurchaseItem = PurchaseGroup['items'][number];

@Injectable()
export class DailyPurchaseListService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly media: PublicMediaUrlService,
  ) {}

  async list(query: DailyPurchaseQueryDto): Promise<DailyPurchaseListDto> {
    const today = asTehranDay(new Date());
    const day = query.day ?? today;
    if (!isValidDay(day)) throw new BadRequestException('تاریخ فهرست خرید معتبر نیست.');
    const window = query.window ?? 'day';
    const date = dateForDay(day);
    const where: Prisma.OrderItemWhereInput = {
      removedAt: null,
      quantity: { gt: 0 },
      OR: [{ stockSource: null }, { stockSource: 'SUPPLIER' }],
      order: {
        is: {
          ...settledOrdersAwaitingFulfillment,
          supplyCompletedAt: null,
          fulfillmentPlan:
            window === 'unplanned'
              ? { is: null }
              : {
                  is: { supplyDay: window === 'before' ? { lt: date } : date },
                },
        },
      },
      AND: (query.q?.trim() ?? '')
        .split(/\s+/)
        .filter(Boolean)
        .map((part) => {
          const ascii = toAsciiDigits(part);
          const persian = ascii.replace(/[0-9]/g, (digit) => '۰۱۲۳۴۵۶۷۸۹'[Number(digit)]);
          const alternatives = [...new Set([part, ascii, persian])];
          return {
            OR: alternatives.flatMap((value) => {
              const search = {
                contains: value.replace(/[\\%_]/g, '\\$&'),
                mode: 'insensitive' as const,
              };
              return [
                { productNameSnapshot: search },
                { variantNameSnapshot: search },
                { sizeLabelSnapshot: search },
                { skuSnapshot: search },
                { order: { is: { orderNumber: search } } },
              ];
            }),
          };
        }),
    };
    const supplierKey = query.supplier?.toLowerCase();
    const { lines, suppliers } = await this.prisma.$transaction(
      async (tx) => {
        const suppliers = await tx.orderItem.groupBy({
          where,
          by: ['supplierIdSnapshot', 'supplierNameSnapshot'],
          orderBy: [{ supplierNameSnapshot: 'asc' }, { supplierIdSnapshot: 'asc' }],
        });
        const lines = await tx.orderItem.findMany({
          where: { ...where, supplierIdSnapshot: supplierKey === unassigned ? null : supplierKey },
          select,
          orderBy: [{ order: { createdAt: 'desc' } }, { id: 'asc' }],
        });
        return { lines, suppliers };
      },
      { isolationLevel: 'RepeatableRead' },
    );
    const supplierNames = new Map<string, string>();
    for (const supplier of suppliers) {
      const key = supplier.supplierIdSnapshot ?? unassigned;
      const name =
        key === unassigned
          ? 'بدون تأمین‌کننده'
          : supplier.supplierNameSnapshot || 'تأمین‌کنندهٔ ثبت‌شده';
      const current = supplierNames.get(key);
      if (!current || (supplier.supplierNameSnapshot && current === 'تأمین‌کنندهٔ ثبت‌شده'))
        supplierNames.set(key, name);
    }

    const groups = new Map<string, Map<string, PurchaseItem>>();
    for (const line of lines) {
      const supplier = line.supplierIdSnapshot ?? unassigned;
      const items = groups.get(supplier) ?? new Map<string, PurchaseItem>();
      if (!groups.has(supplier)) groups.set(supplier, items);

      // Catalog variants have a stable identity. A manually named line does not.
      const key = line.variantId
        ? JSON.stringify([line.variantId, line.sizeLabelSnapshot, line.platingType])
        : line.id;
      const uploaded = line.imageMedia?.deletedAt === null ? line.imageMedia : null;
      const image = uploaded ?? line.variant?.product.media[0]?.media;
      const current = items.get(key) ?? {
        key,
        name: line.productNameSnapshot,
        variant: line.variantNameSnapshot,
        size: line.sizeLabelSnapshot,
        plating: line.platingType,
        imageUrl: image?.mimeType.startsWith('image/')
          ? this.media.resolve(image.storageKey)
          : null,
        quantity: 0,
        orders: [],
      };
      const plan = line.order.fulfillmentPlan;
      current.quantity += line.quantity;
      // One order can have several identical manual additions for the same catalog item.
      const order = current.orders.find(({ orderId }) => orderId === line.order.id);
      if (order) order.quantity += line.quantity;
      else
        current.orders.push({
          orderId: line.order.id,
          orderNumber: line.order.orderNumber,
          quantity: line.quantity,
          dueDay: plan ? civilDay(plan.supplyDay) : null,
          urgent: line.order.shippingPriority === 'URGENT',
        });
      items.set(key, current);
    }

    const collator = new Intl.Collator('fa');
    const options = Array.from(supplierNames, ([key, name]) => ({ key, name })).sort((a, b) => {
      if (a.key === unassigned) return 1;
      if (b.key === unassigned) return -1;
      return collator.compare(a.name, b.name) || a.key.localeCompare(b.key);
    });
    const list: PurchaseGroup[] = options.flatMap(({ key, name }) => {
      const items = groups.get(key);
      return items
        ? [
            {
              key,
              name,
              items: [...items.values()].sort(
                (a, b) => collator.compare(a.name, b.name) || a.key.localeCompare(b.key),
              ),
            },
          ]
        : [];
    });
    return {
      day,
      today,
      suppliers: options,
      groups: list,
      supplierCount: list.filter(({ key }) => key !== unassigned).length,
      itemCount: list.reduce((sum, group) => sum + group.items.length, 0),
      quantity: lines.reduce((sum, line) => sum + line.quantity, 0),
    };
  }
}
