import { BadRequestException, ConflictException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CatalogService } from '../src/modules/catalog/catalog.service';
import { PublicMediaUrlService } from '../src/modules/catalog/public-media-url.service';
import { OrdersService } from '../src/modules/orders/orders.service';
import { PricingService } from '../src/modules/pricing/pricing.service';
import { createIsolatedTestDatabase } from './support/isolated-test-database';

it('synchronizes a reviewed single price, preserves discounts and independent prices, and rejects stale reviews', async () => {
  const { db, close } = await createIsolatedTestDatabase();
  const config = new ConfigService({
    OTP_PEPPER: 'local-price-review-only',
    SHIPPING_PROVIDER: 'disabled',
    MANUAL_SHIPPING_COST_TOMAN: 700,
  });
  const catalog = new CatalogService(db, new PublicMediaUrlService(config));
  const pricing = new PricingService(db);
  const orders = new OrdersService(db, undefined, config);
  try {
    const actor = await db.user.create({ data: { phone: '+989000000012' } });
    const category = await db.category.create({ data: { name: 'Rings', slug: 'pf09-rings' } });
    const warehouse = await db.warehouse.create({
      data: { code: 'PF09', name: 'Fixture', isDefault: true },
    });
    const single = await db.product.create({
      data: {
        name: 'Silver fixture',
        slug: 'pf09-single',
        status: 'ACTIVE',
        kind: 'JEWELRY',
        salePriceToman: 44_000_000,
        compareAtPriceToman: 50_000_000,
        categories: { create: { categoryId: category.id } },
        variants: { create: { sku: 'PF09-S', weightGrams: 24.63, salePriceToman: 43_000_000 } },
      },
      include: { variants: true },
    });
    const first = single.variants[0]!;
    await db.inventory.create({
      data: { variantId: first.id, warehouseId: warehouse.id, onHand: 3 },
    });
    await catalog.updateProduct(single.id, { name: 'Rename keeps historical prices' }, actor.id);
    expect(
      (await db.productVariant.findUniqueOrThrow({ where: { id: first.id } })).salePriceToman,
    ).toBe(43_000_000);
    const review = {
      expectedSalePriceToman: single.salePriceToman,
      expectedCompareAtPriceToman: single.compareAtPriceToman,
      singleVariant: { id: first.id, expectedUpdatedAt: first.updatedAt.toISOString() },
    };
    const proposal = { salePriceToman: 46_797_000, priceReview: review };
    await expect(
      catalog.updateProduct(single.id, { salePriceToman: 46.5, priceReview: review }, actor.id),
    ).rejects.toBeInstanceOf(BadRequestException);
    const updated = await catalog.updateProduct(single.id, proposal, actor.id);
    expect(updated).toMatchObject({
      salePriceToman: 46_797_000,
      compareAtPriceToman: 50_000_000,
      variants: [{ sku: first.sku, salePriceToman: null }],
    });
    await expect(catalog.updateProduct(single.id, proposal, actor.id)).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(
      await db.productPriceHistory.findMany({ where: { productId: single.id } }),
    ).toMatchObject([
      {
        previousPriceToman: 44_000_000,
        newPriceToman: 46_797_000,
        previousCompareAtPriceToman: 50_000_000,
        newCompareAtPriceToman: 50_000_000,
        changedByUserId: actor.id,
      },
    ]);

    const publicProduct = await catalog.getPublicProduct(single.slug);
    expect(publicProduct).toMatchObject({
      salePriceToman: 46_797_000,
      compareAtPriceToman: 50_000_000,
      variants: [{ salePriceToman: 46_797_000, compareAtPriceToman: 50_000_000 }],
    });
    const quote = await orders.quotePrice(actor.id, {
      shippingAddress: {
        recipientName: 'کاربر آزمون',
        phone: actor.phone,
        province: 'تهران',
        city: 'تهران',
        addressLine: 'نشانی ساختگی آزمون',
        postalCode: '1234567890',
      },
      items: [{ variantId: first.id, quantity: 1 }],
    });
    expect(quote).toMatchObject({
      discountTotalToman: 0,
      shippingTotalToman: 700,
      payableToman: 46_797_700,
    });

    const currentFirst = updated.variants[0]!;
    const concurrentInput = {
      expectedSalePriceToman: 46_797_000,
      expectedCompareAtPriceToman: 50_000_000,
      singleVariant: { id: first.id, expectedUpdatedAt: currentFirst.updatedAt.toISOString() },
    };
    const results = await Promise.allSettled([
      catalog.updateProduct(
        single.id,
        { salePriceToman: 47_000_000, priceReview: concurrentInput },
        actor.id,
      ),
      pricing.setSalePrice(single.id, { salePriceToman: 48_000_000 }, actor.id),
    ]);
    const history = await db.productPriceHistory.findMany({
      where: { productId: single.id },
      orderBy: { createdAt: 'asc' },
    });
    expect(results.filter((item) => item.status === 'fulfilled').length).toBeGreaterThanOrEqual(1);
    expect(history[0]?.previousPriceToman).toBe(44_000_000);
    for (let index = 1; index < history.length; index += 1) {
      expect(history[index]!.previousPriceToman).toBe(history[index - 1]!.newPriceToman);
    }
    const price = await db.product.findUniqueOrThrow({ where: { id: single.id } });
    expect(price.salePriceToman).toBe(history.at(-1)?.newPriceToman);

    const multi = await db.product.create({
      data: {
        name: 'Multi fixture',
        slug: 'pf09-multi',
        salePriceToman: 300_000,
        variants: {
          create: [
            { sku: 'PF09-M1', salePriceToman: 250_000, compareAtPriceToman: 300_000 },
            { sku: 'PF09-M2', compareAtPriceToman: 400_000 },
          ],
        },
      },
      include: { variants: { orderBy: { sku: 'asc' } } },
    });
    const multiReview = { expectedSalePriceToman: 300_000, expectedCompareAtPriceToman: null };
    await expect(
      catalog.updateProduct(
        multi.id,
        {
          salePriceToman: 400_000,
          priceReview: multiReview,
        },
        actor.id,
      ),
    ).rejects.toThrow('PF09-M2');
    expect(await db.productPriceHistory.count({ where: { productId: multi.id } })).toBe(0);
    const changed = await catalog.updateProduct(
      multi.id,
      { salePriceToman: 312_513, priceReview: multiReview },
      actor.id,
    );
    expect(changed.salePriceToman).toBe(312_513);
    expect(
      await db.productVariant.findMany({ where: { productId: multi.id }, orderBy: { sku: 'asc' } }),
    ).toEqual(multi.variants);
  } finally {
    await close();
  }
}, 30000);
