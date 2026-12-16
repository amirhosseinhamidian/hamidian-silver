import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import { formatTehranDate } from '../src/modules/campaigns/campaign-calendar';
import {
  campaignQuotaTotals,
  captureCampaignQuota,
  lockQuotaCampaigns,
  planQuotaAllocations,
  planQuotaCapacity,
  readPublicQuotas,
  reacquireCampaignQuota,
  releaseCampaignQuota,
} from '../src/modules/campaigns/campaign-quota';
import { CampaignQuotasService } from '../src/modules/campaigns/campaign-quotas.service';
import { CampaignsService } from '../src/modules/campaigns/campaigns.service';
import { PublicMediaUrlService } from '../src/modules/catalog/public-media-url.service';
import { PromotionsService } from '../src/modules/promotions/promotions.service';
import { createIsolatedTestDatabase } from './support/isolated-test-database';

it('keeps variant buckets isolated, records manual corrections once, and serializes the last reservation', async () => {
  const { db, close } = await createIsolatedTestDatabase();
  try {
    const owner = await db.user.create({ data: { phone: '+982100005491' } });
    const warehouse = await db.warehouse.create({
      data: { code: 'MCR-T09', name: 'انبار آزمایش', isDefault: true },
    });
    const promotions = new PromotionsService(db);
    const quotas = new CampaignQuotasService(db, promotions);
    const campaigns = new CampaignsService(db, new PublicMediaUrlService(new ConfigService()));
    const now = new Date();
    const draft = {
      name: 'فروش آزمایشی',
      goal: 'سهمیهٔ اختصاصی',
      message: 'محصولات منتخب',
      managementPurpose: 'SALES' as const,
      activityVersion: 2 as const,
      allProducts: true,
      productSlugs: [],
      categorySlugs: [],
      budgetToman: 2_000_000,
      startsTehran: formatTehranDate(new Date(now.getTime() - 3_600_000)),
      endsTehran: formatTehranDate(new Date(now.getTime() + 3_600_000)),
      bannerEnabled: false,
      bannerPriority: 0,
    };
    const rule = {
      kind: 'PERCENT' as const,
      value: 2_000,
      minSubtotalToman: 0,
      maxDiscountToman: 2_000_000,
      maxDiscountBps: 5_000,
      priority: 10,
      bundleProductSlugs: [],
      expectedVersion: 0,
      v2Policy: { scopeMode: 'DYNAMIC' as const },
    };
    const offer = await campaigns.create({ ...draft, slug: 'quota-variants' }, owner.id);
    const otherOffer = await campaigns.create({ ...draft, slug: 'quota-shared' }, owner.id);
    await promotions.save(offer.id, rule, owner.id);
    await promotions.save(otherOffer.id, rule, owner.id);
    const makeVariant = (sku: string, onHand: number) => ({
      sku,
      salePriceToman: 4_500_000,
      campaignBasePriceToman: 5_000_000,
      inventories: { create: { warehouseId: warehouse.id, onHand } },
    });
    const product = await db.product.create({
      data: {
        slug: 'quota-ring',
        name: 'انگشتر',
        status: 'ACTIVE',
        salePriceToman: 4_500_000,
        campaignBasePriceToman: 5_000_000,
        variants: {
          create: [makeVariant('QUOTA-A', 2), makeVariant('QUOTA-B', 3), makeVariant('QUOTA-C', 5)],
        },
      },
      include: { variants: { orderBy: { sku: 'asc' } } },
    });
    const [a, b, unset] = product.variants;
    const command = (limit: number, variantId?: string) => ({
      slug: product.slug,
      variantId,
      limit,
      manualSold: 0,
      expectedRevision: 0,
      reason: 'ثبت سقف سهمیه',
      requestId: randomUUID(),
    });
    await expect(
      quotas.saveBatch(offer.id, [command(1, a.id), command(4, b.id)], owner.id),
    ).rejects.toMatchObject({ status: 400 });
    expect(await db.campaignQuota.count({ where: { campaignId: offer.id } })).toBe(0);
    const batch = [command(2, a.id), command(2, b.id)];
    const batches = await Promise.all([
      quotas.saveBatch(offer.id, batch, owner.id),
      quotas.saveBatch(offer.id, batch, owner.id),
    ]);
    expect(batches.map(({ items }) => items.map(({ revision }) => revision))).toEqual([
      [1, 1],
      [1, 1],
    ]);
    expect(await db.campaignQuotaChange.count({ where: { quota: { campaignId: offer.id } } })).toBe(
      2,
    );
    await expect(quotas.save(offer.id, command(1), owner.id)).rejects.toMatchObject({
      status: 409,
    });
    await quotas.save(otherOffer.id, command(3), owner.id);
    await expect(quotas.save(otherOffer.id, command(1, b.id), owner.id)).rejects.toMatchObject({
      status: 409,
    });
    expect(await quotas.get(offer.id, product.slug)).toMatchObject({
      mode: 'VARIANT',
      variantOptions: [
        { id: a.id, active: true },
        { id: b.id, active: true },
        { id: unset.id, active: true },
      ],
    });

    const before = await db.inventory.findMany({ orderBy: { variantId: 'asc' } });
    const sale = { ...command(2, a.id), expectedRevision: 1, manualSold: 2, reason: 'فروش حضوری' };
    const repeated = await Promise.all([
      quotas.save(offer.id, sale, owner.id),
      quotas.save(offer.id, sale, owner.id),
    ]);
    expect(repeated.map(({ revision }) => revision)).toEqual([2, 2]);
    await expect(
      quotas.save(offer.id, { ...sale, reason: 'درخواست دیگری' }, owner.id),
    ).rejects.toMatchObject({ status: 409 });
    const corrected = await quotas.save(
      offer.id,
      { ...command(2, a.id), expectedRevision: 2, manualSold: 1, reason: 'اصلاح ثبت حضوری' },
      owner.id,
    );
    expect(corrected).toMatchObject({
      manualSold: 1,
      siteSold: 0,
      availableQuota: 1,
      history: [
        { revision: 3, manualDelta: -1, reason: 'اصلاح ثبت حضوری', actorUserId: owner.id },
        { revision: 2, manualDelta: 2, reason: 'فروش حضوری' },
        { revision: 1, manualDelta: 0 },
      ],
    });
    expect(await db.inventory.findMany({ orderBy: { variantId: 'asc' } })).toEqual(before);
    expect(await db.order.count()).toBe(0);
    expect(await db.orderPriceQuote.count()).toBe(0);

    await db.inventory.update({
      where: { warehouseId_variantId: { warehouseId: warehouse.id, variantId: b.id } },
      data: { onHand: 1 },
    });
    expect(await quotas.get(offer.id, product.slug, b.id)).toMatchObject({
      limit: 2,
      remaining: 2,
      availableQuota: 1,
      sellableStock: 1,
      quotaStockShortfall: 1,
    });
    expect(
      await campaigns.selectProducts({ campaignId: offer.id, selected: [product.slug] }),
    ).toMatchObject({
      items: [{ slug: product.slug, quotaRemaining: 2, festivalPriceToman: null }],
    });
    const line = (variantId: string, quantity = 1) => ({
      productId: product.id,
      variantId,
      quantity,
    });
    const capacity = await planQuotaCapacity(
      db,
      offer.id,
      [line(a.id), line(b.id, 2), line(unset.id)],
      true,
    );
    expect(capacity.map(({ quantity }) => quantity)).toEqual([1, 1, 0]);
    expect(await planQuotaAllocations(db, offer.id, [line(unset.id)])).toBeNull();
    expect(
      await planQuotaAllocations(db, otherOffer.id, [line(a.id, 2), line(b.id, 2)]),
    ).toBeNull();
    expect(await campaignQuotaTotals(db, offer.id)).toMatchObject({
      products: 1,
      limit: 4,
      manualSold: 1,
    });
    expect(await readPublicQuotas(db, [product.id], now, offer.id)).toEqual(new Map());
    expect(
      await campaigns.simulate(offer.id, {
        expectedRevision: 2,
        items: [{ slug: product.slug, variantId: a.id, quantity: 2, unitSalePriceToman: 1 }],
        shippingToman: 0,
        hasPaidOrder: false,
      }),
    ).toMatchObject({
      quotaLimited: true,
      merchandiseDiscountToman: 500_000,
      payableToman: 8_500_000,
    });

    const createOrder = (orderNumber: string) =>
      db.$transaction(async (tx) => {
        await lockQuotaCampaigns(tx, [offer.id]);
        const allocations = await planQuotaAllocations(tx, offer.id, [line(a.id)]);
        if (!allocations) return null;
        return tx.order.create({
          data: {
            orderNumber,
            userId: owner.id,
            warehouseId: warehouse.id,
            merchandiseTotalToman: 4_500_000,
            grandTotalToman: 4_500_000,
            reservationExpiresAt: new Date(Date.now() + 600_000),
            campaignQuotaRestricted: true,
            campaignQuotaAllocations: { createMany: { data: allocations } },
          },
          select: { id: true },
        });
      });
    const winning = (
      await Promise.all([createOrder('T09-RACE-A'), createOrder('T09-RACE-B')])
    ).filter((order) => order !== null);
    expect(winning).toHaveLength(1);
    const [{ id: orderId }] = winning;
    await expect(
      quotas.save(offer.id, { ...command(2, a.id), expectedRevision: 3, manualSold: 2 }, owner.id),
    ).rejects.toMatchObject({ status: 400 });
    await db.campaign.updateMany({
      where: { id: { in: [offer.id, otherOffer.id] } },
      data: { status: 'ACTIVE' },
    });
    const [secondBucket] = (await planQuotaAllocations(db, otherOffer.id, [line(b.id)])) ?? [];
    await db.campaignQuotaAllocation.create({ data: { orderId, ...secondBucket } });
    const orderOperation = (run: typeof releaseCampaignQuota) =>
      db.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM "orders" WHERE id = ${orderId}::uuid FOR UPDATE`;
        await run(tx, orderId);
      });
    await orderOperation(releaseCampaignQuota);
    await orderOperation(releaseCampaignQuota);
    expect(await db.campaignQuotaAllocation.count({ where: { orderId, state: 'RELEASED' } })).toBe(
      2,
    );
    await db.campaign.update({ where: { id: otherOffer.id }, data: { status: 'ENDED' } });
    await expect(orderOperation(reacquireCampaignQuota)).rejects.toBeDefined();
    expect(await db.campaignQuotaAllocation.count({ where: { orderId, state: 'RELEASED' } })).toBe(
      2,
    );
    await db.campaign.update({ where: { id: otherOffer.id }, data: { status: 'ACTIVE' } });
    await orderOperation(reacquireCampaignQuota);
    await db.campaign.update({ where: { id: otherOffer.id }, data: { status: 'ENDED' } });
    await orderOperation(captureCampaignQuota);
    await orderOperation(releaseCampaignQuota);
    expect(await db.campaignQuotaAllocation.count({ where: { orderId, state: 'CAPTURED' } })).toBe(
      2,
    );
    expect(await quotas.get(offer.id, product.slug, a.id)).toMatchObject({
      siteSold: 1,
      reserved: 0,
      remaining: 0,
    });
  } finally {
    await close();
  }
});
