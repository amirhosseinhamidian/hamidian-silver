import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import { OrderStatus, PaymentStatus, ProductStatus } from '../src/generated/prisma/enums';
import { PrismaService } from '../src/infrastructure/database/prisma.service';
import { CatalogService } from '../src/modules/catalog/catalog.service';
import { PublicMediaUrlService } from '../src/modules/catalog/public-media-url.service';
import { OrdersService } from '../src/modules/orders/orders.service';

it('keeps paid order history readable after the public product is archived', async () => {
  const mediaOrigin = 'https://media.example.test';
  const config = new ConfigService({ MEDIA_PUBLIC_BASE_URL: mediaOrigin });
  const db = new PrismaService(config);
  const publicMedia = new PublicMediaUrlService(config);
  const catalog = new CatalogService(db, publicMedia);
  const orders = new OrdersService(db, publicMedia);
  const key = randomUUID();
  const orderNumber = key.replaceAll('-', '');
  const phone = `+0${BigInt(`0x${orderNumber.slice(0, 12)}`)}`;
  const productSlug = `watch-history-${key}`;
  const storageKey = `products/${productSlug}.webp`;
  const snapshot = {
    productNameSnapshot: 'ساعت قدیمی',
    skuSnapshot: `OLD-${key}`,
    quantity: 2,
    unitSalePriceToman: 600_000,
    lineTotalToman: 1_200_000,
  };

  try {
    const user = await db.user.create({ data: { phone } });
    const warehouse = await db.warehouse.create({ data: { code: key, name: 'Order history' } });
    const product = await db.product.create({
      data: {
        name: 'عنوان جدید ساعت',
        slug: productSlug,
        status: ProductStatus.ACTIVE,
        salePriceToman: 700_000,
        variants: { create: { sku: key } },
        media: {
          create: {
            isPrimary: true,
            media: { create: { storageKey, mimeType: 'image/webp', width: 800, sizeBytes: 1024 } },
          },
        },
      },
      include: { variants: true },
    });
    const paidAt = new Date();
    const order = await db.order.create({
      data: {
        orderNumber,
        userId: user.id,
        warehouseId: warehouse.id,
        createdAt: new Date(paidAt.getTime() - 1_000),
        status: OrderStatus.PAID,
        merchandiseTotalToman: snapshot.lineTotalToman,
        grandTotalToman: snapshot.lineTotalToman,
        reservationExpiresAt: paidAt,
        paidAt,
        payment: {
          create: { status: PaymentStatus.PAID, amountToman: snapshot.lineTotalToman, paidAt },
        },
        items: { create: { ...snapshot, variantId: product.variants[0]!.id } },
      },
      include: { items: true, payment: true },
    });

    await expect(catalog.getPublicProduct(productSlug)).resolves.toMatchObject({ id: product.id });
    await expect(orders.getMyOrder(user.id, order.id)).resolves.toMatchObject({
      items: [{ ...snapshot, productSlug }],
    });

    await catalog.updateProductStatus(product.id, ProductStatus.ARCHIVED);

    await expect(catalog.getPublicProduct(productSlug)).rejects.toThrow('not found');
    const historicalOrder = {
      id: order.id,
      status: OrderStatus.PAID,
      grandTotalToman: snapshot.lineTotalToman,
      payment: { status: PaymentStatus.PAID },
      items: [
        {
          ...snapshot,
          productSlug: '',
          primaryMedia: { url: `${mediaOrigin}/${storageKey}`, mimeType: 'image/webp' },
        },
      ],
    };
    await expect(orders.getMyOrder(user.id, order.id)).resolves.toMatchObject(historicalOrder);
    await expect(orders.listMyOrders(user.id, {})).resolves.toMatchObject([historicalOrder]);
    await expect(orders.listOrders({ orderId: order.id })).resolves.toMatchObject([
      historicalOrder,
    ]);
    await expect(
      db.order.findUnique({ where: { id: order.id }, include: { items: true, payment: true } }),
    ).resolves.toEqual(order);
  } finally {
    await db.payment.deleteMany({ where: { order: { orderNumber } } });
    await db.order.deleteMany({ where: { orderNumber } });
    await db.product.deleteMany({ where: { slug: productSlug } });
    await db.media.deleteMany({ where: { storageKey } });
    await db.warehouse.deleteMany({ where: { code: key } });
    await db.user.deleteMany({ where: { phone } });
    await db.$disconnect();
  }
});
