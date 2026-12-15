import { ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import request from 'supertest';
import { configureApiRouting } from '../src/app.setup';
import { AuditTrailInterceptor } from '../src/modules/audit/audit.interceptor';
import { AuditService } from '../src/modules/audit/audit.service';
import { PermissionsGuard } from '../src/modules/authorization/permissions.guard';
import { formatTehranDate } from '../src/modules/campaigns/campaign-calendar';
import { CampaignLandingsService } from '../src/modules/campaigns/campaign-landings.service';
import { CampaignQuotasService } from '../src/modules/campaigns/campaign-quotas.service';
import { CampaignsController } from '../src/modules/campaigns/campaigns.controller';
import { CampaignsService } from '../src/modules/campaigns/campaigns.service';
import { CatalogService } from '../src/modules/catalog/catalog.service';
import { PublicMediaUrlService } from '../src/modules/catalog/public-media-url.service';
import { PromotionsService } from '../src/modules/promotions/promotions.service';
import { createIsolatedTestDatabase } from './support/isolated-test-database';

it('keeps roles separate, manages activities in context, and preserves their own histories', async () => {
  const { db, close } = await createIsolatedTestDatabase();
  const media = new PublicMediaUrlService(new ConfigService());
  const promotions = new PromotionsService(db);
  const landings = new CampaignLandingsService(db, new CatalogService(db, media), media);
  const campaigns = new CampaignsService(db, media, landings);
  const testing = await Test.createTestingModule({
    controllers: [CampaignsController],
    providers: [
      { provide: CampaignsService, useValue: campaigns },
      { provide: APP_GUARD, useClass: PermissionsGuard },
      { provide: APP_INTERCEPTOR, useValue: new AuditTrailInterceptor(new AuditService(db)) },
    ],
  }).compile();
  const app = testing.createNestApplication();
  try {
    const owner = await db.user.create({ data: { phone: '+982100005411' } });
    const analyst = await db.user.create({ data: { phone: '+982100005412' } });
    const scopes = new Map([
      [
        'writer',
        {
          userId: owner.id,
          permissionCodes: ['settings.read', 'settings.write'],
          roleCodes: ['ADMIN'],
        },
      ],
      [
        'reader',
        { userId: analyst.id, permissionCodes: ['settings.read'], roleCodes: ['MANAGER'] },
      ],
    ]);
    app.use((req: IncomingMessage & { auth?: unknown }, _res: unknown, next: () => void) => {
      req.auth = scopes.get(req.headers.authorization ?? '');
      next();
    });
    configureApiRouting(app);
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
        transformOptions: { enableImplicitConversion: true },
      }),
    );
    await app.init();
    const http = request(app.getHttpServer());
    const path = '/api/v1/campaigns';
    const post = () => http.post(path).set('authorization', 'writer');
    const patch = (id: string) => http.patch(`${path}/${id}`).set('authorization', 'writer');
    const draft = {
      name: 'فعالیت آزمایشی',
      goal: 'بررسی روابط',
      message: 'محصولات منتخب',
      budgetToman: 0,
      allProducts: true,
      productSlugs: [],
      categorySlugs: [],
      startsTehran: formatTehranDate(new Date(Date.now() - 3_600_000)),
      endsTehran: formatTehranDate(new Date(Date.now() + 3_600_000)),
      bannerEnabled: false,
      bannerPriority: 0,
    };
    const festival = { ...draft, kind: 'FESTIVAL', activityVersion: 2 };
    const sale = { ...draft, managementPurpose: 'SALES', budgetToman: 2_000 };
    const marketing = { ...draft, kind: 'MARKETING', activityVersion: 2, channel: 'email' };

    await http.get(path).expect(401);
    await http
      .post(path)
      .set('authorization', 'reader')
      .send({ ...festival, slug: 'no-write' })
      .expect(403);
    await post()
      .send({ ...festival, slug: 'bad-budget', budgetToman: 2_000 })
      .expect(400);
    await post()
      .send({ ...festival, slug: 'bad-version', activityVersion: 1 })
      .expect(400);
    const first = (
      await post()
        .send({ ...festival, slug: 'spring-showcase' })
        .expect(201)
    ).body;
    const second = (
      await post()
        .send({ ...festival, slug: 'summer-showcase' })
        .expect(201)
    ).body;
    const legacy = (
      await post()
        .send({ ...draft, slug: 'legacy-showcase', kind: 'FESTIVAL' })
        .expect(201)
    ).body;
    expect(await db.campaign.findUnique({ where: { id: first.id } })).toMatchObject({
      activityVersion: 2,
      channel: 'festival',
      budgetToman: 0,
    });
    expect(legacy.activityVersion).toBeUndefined();
    await http
      .post(`${path}/${first.id}/simulation`)
      .set('authorization', 'reader')
      .send({
        customerId: analyst.id,
        expectedRevision: 1,
        items: [{ slug: 'fixture', quantity: 1, unitSalePriceToman: 1 }],
        shippingToman: 0,
        hasPaidOrder: false,
      })
      .expect(403);
    await expect(
      promotions.save(
        first.id,
        {
          kind: 'PERCENT',
          value: 100,
          maxDiscountToman: 500,
          maxDiscountBps: 100,
          minSubtotalToman: 0,
          priority: 0,
          bundleProductSlugs: [],
          expectedVersion: 0,
        },
        owner.id,
      ),
    ).rejects.toThrow('linked sales offer');
    await expect(
      new CampaignQuotasService(db, promotions).save(
        first.id,
        {
          slug: 'any-product',
          limit: 1,
          manualSold: 0,
          expectedRevision: 0,
        },
        owner.id,
      ),
    ).rejects.toThrow('linked sales offer');

    await post()
      .send({ ...sale, slug: 'bad-owner', salesFestivalId: legacy.id })
      .expect(400);
    const rings = (
      await post()
        .send({ ...sale, slug: 'ring-offer', salesFestivalId: first.id })
        .expect(201)
    ).body;
    const chains = (
      await post()
        .send({ ...sale, slug: 'chain-offer' })
        .expect(201)
    ).body;
    await patch(chains.id)
      .send({ ...draft, salesFestivalId: chains.id, expectedRevision: 1 })
      .expect(400);
    await patch(chains.id)
      .send({ ...draft, salesFestivalId: rings.id, expectedRevision: 1 })
      .expect(400);
    await http
      .patch(`${path}/${chains.id}`)
      .set('authorization', 'reader')
      .send({ ...draft, salesFestivalId: first.id, expectedRevision: 1 })
      .expect(403);
    await patch(chains.id)
      .send({ ...draft, salesFestivalId: first.id, expectedRevision: 1 })
      .expect(200);
    await patch(chains.id)
      .send({ ...draft, salesFestivalId: null, expectedRevision: 1 })
      .expect(409);
    await patch(chains.id)
      .send({ ...draft, expectedRevision: 2 })
      .expect(200);
    const linkedSales = await http
      .get(path)
      .set('authorization', 'reader')
      .query({ view: 'sales', festivalId: first.id })
      .expect(200);
    expect(linkedSales.body.items.map(({ id }: { id: string }) => id).sort()).toEqual(
      [rings.id, chains.id].sort(),
    );
    const festivals = await http
      .get(path)
      .set('authorization', 'reader')
      .query({ view: 'festivals', activityVersion: 2 })
      .expect(200);
    expect(festivals.body.items.map(({ id }: { id: string }) => id).sort()).toEqual(
      [first.id, second.id].sort(),
    );

    const destinationPath = '/products';
    await post()
      .send({
        ...marketing,
        slug: 'bad-association',
        marketing: {
          destinationPath,
          relatedFestivalId: second.id,
          relatedSalesCampaignId: rings.id,
        },
      })
      .expect(400);
    await post()
      .send({
        ...marketing,
        activityVersion: undefined,
        slug: 'bad-mixed-version-association',
        marketing: {
          destinationPath,
          relatedFestivalId: second.id,
          relatedSalesCampaignId: rings.id,
        },
      })
      .expect(400);
    const directAndIndirect = (
      await post()
        .send({
          ...marketing,
          slug: 'linked-marketing',
          marketing: {
            destinationPath,
            relatedFestivalId: first.id,
            relatedSalesCampaignId: rings.id,
          },
        })
        .expect(201)
    ).body;
    const independent = (
      await post()
        .send({
          ...marketing,
          slug: 'independent-marketing',
          marketing: { destinationPath },
        })
        .expect(201)
    ).body;
    const race = await Promise.all([
      post().send({
        ...marketing,
        slug: 'concurrent-marketing',
        marketing: {
          destinationPath,
          relatedFestivalId: first.id,
          relatedSalesCampaignId: chains.id,
        },
      }),
      patch(chains.id).send({ ...draft, salesFestivalId: second.id, expectedRevision: 3 }),
    ]);
    expect(race.filter(({ status }) => status >= 200 && status < 300)).toHaveLength(1);
    await patch(rings.id)
      .send({ ...draft, salesFestivalId: null, expectedRevision: 1 })
      .expect(409);
    const linkedMarketing = await http
      .get(path)
      .set('authorization', 'reader')
      .query({ view: 'marketing', festivalId: first.id })
      .expect(200);
    const ids = linkedMarketing.body.items.map(({ id }: { id: string }) => id);
    expect(ids.filter((id: string) => id === directAndIndirect.id)).toHaveLength(1);
    expect(ids).not.toContain(independent.id);
    expect(legacy.activityRole).toBe('FESTIVAL');
    const relatedUrl = `${path}/${first.id}/relationships`;
    await http.get(relatedUrl).expect(401);
    const related = await http.get(relatedUrl).set('authorization', 'reader').expect(200);
    expect(
      related.body.items.filter(({ id }: { id: string }) => id === directAndIndirect.id),
    ).toMatchObject([
      {
        activityRole: 'MARKETING',
        status: 'DRAFT',
        relationships: ['DIRECT_MARKETING', 'MARKETING_VIA_SALES'],
      },
    ]);
    const reverse = await http
      .get(`${path}/${directAndIndirect.id}/relationships`)
      .set('authorization', 'reader')
      .expect(200);
    expect(reverse.body.items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: first.id,
          relationships: ['FESTIVAL_VIA_SALES', 'MARKETING_FESTIVAL_TARGET'],
        }),
        expect.objectContaining({ id: rings.id, relationships: ['MARKETING_SALES_TARGET'] }),
      ]),
    );
    const unlinkUrl = `${path}/${directAndIndirect.id}/relationships`;
    const unlink = {
      expectedRevision: 1,
      requestId: randomUUID(),
      reason: 'اصلاح هدف بازاریابی',
      relatedFestivalId: null,
    };
    await http.patch(unlinkUrl).set('authorization', 'reader').send(unlink).expect(403);
    await http
      .patch(unlinkUrl)
      .set('authorization', 'writer')
      .send({ ...unlink, salesFestivalId: null })
      .expect(400);
    await Promise.all(
      [0, 1].map(() =>
        http
          .patch(unlinkUrl)
          .set('authorization', 'writer')
          .set('x-request-id', unlink.requestId)
          .send(unlink)
          .expect(200),
      ),
    );
    await http
      .patch(unlinkUrl)
      .set('authorization', 'writer')
      .send({ ...unlink, reason: 'درخواست متفاوت' })
      .expect(409);
    const auditRows = await db.auditLog.findMany({
      where: { resourceId: directAndIndirect.id, requestId: unlink.requestId },
    });
    expect(auditRows.filter(({ changes }) => changes !== null)).toMatchObject([
      {
        actorUserId: owner.id,
        operationType: 'UPDATE',
        changes: expect.arrayContaining([
          {
            field: 'relatedFestivalId',
            label: 'جشنوارهٔ مرتبط با بازاریابی',
            before: first.id,
            after: null,
          },
        ]),
      },
    ]);
    await patch(rings.id)
      .send({ ...draft, salesFestivalId: second.id, expectedRevision: 1 })
      .expect(200);
    const moved = await campaigns.detail(rings.id, 1);
    expect(moved.history.map(({ snapshot }) => snapshot)).toMatchObject([
      { salesFestivalId: second.id, trackingId: moved.trackingId },
      { salesFestivalId: first.id, trackingId: moved.trackingId },
    ]);
    expect((await campaigns.detail(directAndIndirect.id, 1)).history[1].snapshot).toMatchObject({
      relatedFestivalId: first.id,
      relatedSalesCampaignId: rings.id,
    });
    expect((await campaigns.detail(directAndIndirect.id, 1)).history).toHaveLength(2);
    expect((await campaigns.detail(directAndIndirect.id, 1)).history[0]).toMatchObject({
      action: 'EDIT_RELATIONSHIPS',
      actorUserId: owner.id,
      snapshot: {
        relatedFestivalId: null,
        relatedSalesCampaignId: rings.id,
        reason: unlink.reason,
      },
    });
    expect((await campaigns.detail(first.id, 1)).history).toHaveLength(1);
    await expect(
      db.campaign.update({ where: { id: rings.id }, data: { salesFestivalId: rings.id } }),
    ).rejects.toThrow();
    await expect(
      campaigns.transition(
        rings.id,
        {
          action: 'APPROVE',
          expectedRevision: 2,
          requestId: randomUUID(),
        },
        owner.id,
      ),
    ).rejects.toThrow('Configure a promotion for this sales offer');

    const discard = { expectedRevision: 1, requestId: randomUUID(), reason: 'پیش‌نویس آزمایشی' };
    await http
      .delete(`${path}/${first.id}`)
      .set('authorization', 'writer')
      .send(discard)
      .expect(409);
    await http
      .delete(`${path}/${legacy.id}`)
      .set('authorization', 'writer')
      .send(discard)
      .expect(409);
    await http
      .delete(`${path}/${independent.id}`)
      .set('authorization', 'reader')
      .send(discard)
      .expect(403);
    const independentDetail = await campaigns.detail(independent.id, 1);
    const discarded = await http
      .delete(`${path}/${independent.id}`)
      .set('authorization', 'writer')
      .set('x-request-id', discard.requestId)
      .send(discard)
      .expect(200);
    expect(discarded.body).toMatchObject({ id: independent.id, status: 'ENDED', revision: 2 });
    await http
      .delete(`${path}/${independent.id}`)
      .set('authorization', 'writer')
      .send(discard)
      .expect(200);
    await patch(independent.id)
      .send({ ...draft, expectedRevision: 2 })
      .expect(409);
    const remaining = await http
      .get(path)
      .set('authorization', 'reader')
      .query({ view: 'marketing' })
      .expect(200);
    expect(remaining.body.items).not.toContainEqual(
      expect.objectContaining({ id: independent.id }),
    );
    const discardedDetails = await campaigns.detail(independent.id, 1);
    expect(discardedDetails).toMatchObject({
      trackingId: independentDetail.trackingId,
      history: [
        { action: 'DISCARD_DRAFT', snapshot: { reason: discard.reason } },
        { action: 'CREATE' },
      ],
    });
    expect(
      await db.auditLog.findFirst({
        where: { resourceId: independent.id, requestId: discard.requestId },
      }),
    ).toMatchObject({
      operationType: 'DELETE',
      actorUserId: owner.id,
    });
    const removableFestival = (
      await post()
        .send({ ...festival, slug: 'remove-or-link' })
        .expect(201)
    ).body;
    const discardRace = await Promise.all([
      http
        .delete(`${path}/${removableFestival.id}`)
        .set('authorization', 'writer')
        .send({ ...discard, requestId: randomUUID() }),
      post().send({
        ...marketing,
        slug: 'create-or-discard',
        marketing: { destinationPath, relatedFestivalId: removableFestival.id },
      }),
    ]);
    expect(discardRace.filter(({ status }) => status >= 200 && status < 300)).toHaveLength(1);
    const removableSale = (
      await post()
        .send({ ...sale, activityVersion: 2, slug: 'remove-sale' })
        .expect(201)
    ).body;
    await http
      .delete(`${path}/${removableSale.id}`)
      .set('authorization', 'writer')
      .send({ ...discard, requestId: randomUUID() })
      .expect(200);
    await post()
      .send({
        ...marketing,
        activityVersion: undefined,
        slug: 'target-discarded-sale',
        marketing: { destinationPath, relatedSalesCampaignId: removableSale.id },
      })
      .expect(400);

    const warehouse = await db.warehouse.create({
      data: { code: 'mcr-t04', name: 'موجودی آزمایشی', isDefault: true },
    });
    const product = await db.product.create({
      data: {
        slug: 'mcr-festival-ring',
        name: 'انگشتر آزمایشی',
        status: 'ACTIVE',
        salePriceToman: 500_000,
        variants: {
          create: {
            sku: 'MCR-FESTIVAL-RING',
            inventories: { create: { warehouseId: warehouse.id, onHand: 1 } },
          },
        },
      },
    });
    await landings.save(
      first.id,
      {
        expectedRevision: 1,
        slug: 'spring-showcase',
        seoMode: 'RECURRING',
        title: 'جشنوارهٔ بهار',
        story: 'معرفی محصولات',
        collectionMode: 'MANUAL',
        filters: {},
        manualProductSlugs: [product.slug],
        placements: [],
      },
      owner.id,
    );
    const approved = await campaigns.transition(
      first.id,
      {
        action: 'APPROVE',
        expectedRevision: 2,
        requestId: randomUUID(),
      },
      owner.id,
    );
    await expect(
      campaigns.transition(
        first.id,
        {
          action: 'PUBLISH_NOW',
          expectedRevision: approved.revision,
          requestId: randomUUID(),
        },
        owner.id,
      ),
    ).resolves.toMatchObject({ status: 'ACTIVE' });
    expect(await db.campaignPromotion.count({ where: { campaignId: first.id } })).toBe(0);
    expect(await db.campaignQuota.count({ where: { campaignId: first.id } })).toBe(0);
  } finally {
    try {
      await app.close();
    } finally {
      await close();
    }
  }
});
