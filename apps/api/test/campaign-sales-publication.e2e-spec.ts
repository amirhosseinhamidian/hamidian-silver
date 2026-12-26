import { ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import request from 'supertest';
import { configureApiRouting } from '../src/app.setup';
import { PermissionsGuard } from '../src/modules/authorization/permissions.guard';
import { formatTehranDate } from '../src/modules/campaigns/campaign-calendar';
import { CampaignLandingsController } from '../src/modules/campaigns/campaign-landings.controller';
import { CampaignLandingsService } from '../src/modules/campaigns/campaign-landings.service';
import { CampaignsController } from '../src/modules/campaigns/campaigns.controller';
import { CampaignsService } from '../src/modules/campaigns/campaigns.service';
import { CatalogService } from '../src/modules/catalog/catalog.service';
import { PublicMediaUrlService } from '../src/modules/catalog/public-media-url.service';
import { CampaignLinksService } from '../src/modules/growth-attribution/campaign-links.service';
import { PromotionsService } from '../src/modules/promotions/promotions.service';
import { createIsolatedTestDatabase } from './support/isolated-test-database';

it('reviews and publishes sales drafts, keeping optional catalog pages and their prices in scope', async () => {
  const { db, close } = await createIsolatedTestDatabase();
  const config = new ConfigService({ CAMPAIGN_V2_CHECKOUT_ENABLED: true });
  const media = new PublicMediaUrlService(config);
  const promotions = new PromotionsService(db, config);
  const catalog = new CatalogService(db, media, undefined, promotions);
  const landings = new CampaignLandingsService(db, catalog, media, undefined, config);
  const campaigns = new CampaignsService(db, media, landings, config);
  const module = await Test.createTestingModule({
    controllers: [CampaignsController, CampaignLandingsController],
    providers: [
      { provide: CampaignsService, useValue: campaigns },
      { provide: CampaignLandingsService, useValue: landings },
      { provide: APP_GUARD, useClass: PermissionsGuard },
    ],
  }).compile();
  const app = module.createNestApplication();
  try {
    const owner = await db.user.create({
      data: { phone: '+982100002424', firstName: 'مدیر', lastName: 'انتشار' },
    });
    app.use((req: IncomingMessage & { auth?: unknown }, _res: unknown, next: () => void) => {
      req.auth = {
        userId: owner.id,
        permissionCodes:
          req.headers.authorization === 'editor'
            ? ['settings.read', 'settings.write']
            : ['settings.read'],
      };
      next();
    });
    configureApiRouting(app);
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
    );
    await app.listen(0, '127.0.0.1');
    const http = request(await app.getUrl());
    const root = '/api/v1/campaigns';
    const warehouse = await db.warehouse.create({
      data: { code: 'mcr-t24', name: 'انبار آزمون', isDefault: true },
    });
    const addProduct = (slug: string, onHand: number) =>
      db.product.create({
        data: {
          slug,
          name: slug,
          status: 'ACTIVE',
          salePriceToman: 500_000,
          campaignBasePriceToman: 500_000,
          variants: {
            create: { sku: slug, inventories: { create: { warehouseId: warehouse.id, onHand } } },
          },
        },
      });
    const ring = await addProduct('mcr-t24-ring', 5);
    const image = await db.media.create({
      data: {
        storageKey: 'mcr-t24-banner.png',
        mimeType: 'image/png',
        sizeBytes: 120,
        altText: 'تصویر صفحهٔ فروش',
      },
    });
    const now = Date.now();
    const hour = 3_600_000;
    const draft = {
      name: 'پیشنهاد فروش آزمون',
      goal: 'آزمون انتشار',
      message: 'آزمون',
      managementPurpose: 'SALES' as const,
      activityVersion: 2 as const,
      salesScopeMode: 'DYNAMIC' as const,
      allProducts: false,
      productSlugs: [ring.slug],
      categorySlugs: [],
      budgetToman: 200_000,
      bannerEnabled: false,
      bannerPriority: 0,
      startsTehran: formatTehranDate(new Date(now - hour)),
      endsTehran: formatTehranDate(new Date(now + 3 * hour)),
    };
    const main = await campaigns.create(
      {
        ...draft,
        slug: 'mcr-t24-main',
        allProducts: true,
        productSlugs: [],
        salesScopeMode: 'FIXED',
      },
      owner.id,
    );
    const future = await campaigns.create(
      { ...draft, slug: 'mcr-t24-future', startsTehran: formatTehranDate(new Date(now + hour)) },
      owner.id,
    );
    const rule = {
      kind: 'PERCENT' as const,
      value: 1000,
      minSubtotalToman: 0,
      maxDiscountToman: 100_000,
      maxDiscountBps: 5000,
      priority: 1,
      bundleProductSlugs: [],
      expectedVersion: 0,
      v2Policy: { scopeMode: 'DYNAMIC' as const },
    };
    const page = {
      slug: 'ring-offer-t24',
      title: 'انگشترهای پیشنهاد محدود',
      story: 'ویژهٔ مشتریان دارای کوپن',
      showCountdown: true,
      bannerMediaId: image.id,
    };
    const publicPage = (slug: string) => http.get(`${root}/public/landing/${slug}`);
    const gate = (id: string, action: string) =>
      http
        .get(`${root}/${id}/publication-gate`)
        .query({ action })
        .expect(200)
        .then(({ body }) => body);
    const move = async (
      id: string,
      action: string,
      status = 200,
      expectedRevision?: number,
      requestId = randomUUID(),
    ) =>
      http
        .post(`${root}/${id}/transitions`)
        .set('authorization', 'editor')
        .send({
          action,
          requestId,
          expectedRevision: expectedRevision ?? (await campaigns.detail(id, 1)).revision,
        })
        .expect(status);

    await expect(gate(future.id, 'PUBLISH_NOW')).resolves.toMatchObject({
      ready: false,
      blockers: expect.arrayContaining([
        'The campaign start time has not arrived.',
        'Configure an explicit scope for the version 2 sales offer.',
      ]),
    });
    await expect(gate(main.id, 'SCHEDULE')).resolves.toMatchObject({
      ready: false,
      blockers: expect.arrayContaining([
        'Choose a future start time to schedule this sales offer.',
      ]),
    });
    await move(main.id, 'PUBLISH_NOW', 400);
    await http
      .put(`${root}/${main.id}/sales-page`)
      .send({ expectedRevision: main.revision, page })
      .expect(403);
    await http
      .put(`${root}/${main.id}/sales-page`)
      .set('authorization', 'editor')
      .send({ expectedRevision: main.revision, page: { ...page, slug: '../invalid' } })
      .expect(400);
    await http
      .put(`${root}/${main.id}/sales-page`)
      .set('authorization', 'editor')
      .send({ expectedRevision: main.revision, page })
      .expect(200);
    await http
      .put(`${root}/${main.id}/sales-page`)
      .set('authorization', 'editor')
      .send({ expectedRevision: main.revision, page })
      .expect(409);
    await http
      .put(`${root}/${future.id}/sales-page`)
      .set('authorization', 'editor')
      .send({ expectedRevision: future.revision, page })
      .expect(409);
    await publicPage(page.slug).expect(404);
    await promotions.save(
      main.id,
      {
        ...rule,
        couponCode: 'CODE24',
        minSubtotalToman: 700_000,
        v2Policy: { scopeMode: 'FIXED' },
      },
      owner.id,
    );
    const other = await addProduct('mcr-t24-added-later', 5);
    const noStock = await addProduct('mcr-t24-no-stock', 0);
    const empty = await campaigns.create(
      { ...draft, slug: 'mcr-t24-empty', productSlugs: [noStock.slug] },
      owner.id,
    );
    await promotions.save(empty.id, rule, owner.id);
    const emptyRevision = (await campaigns.detail(empty.id, 1)).revision;
    await landings.saveSalesPage(
      empty.id,
      { expectedRevision: emptyRevision, page: { ...page, slug: 'mcr-t24-out-of-stock' } },
      owner.id,
    );
    await expect(gate(empty.id, 'PUBLISH_NOW')).resolves.toMatchObject({
      ready: false,
      blockers: ['The sales page has no sellable products.'],
    });
    await landings.saveSalesPage(
      empty.id,
      { expectedRevision: emptyRevision + 1, page: null },
      owner.id,
    );
    await move(empty.id, 'PUBLISH_NOW');
    await publicPage('mcr-t24-out-of-stock').expect(404);

    const distinct = await campaigns.create(
      { ...draft, slug: 'mcr-t24-distinct', productSlugs: [other.slug] },
      owner.id,
    );
    await promotions.save(distinct.id, rule, owner.id);
    await landings.saveSalesPage(
      distinct.id,
      {
        expectedRevision: (await campaigns.detail(distinct.id, 1)).revision,
        page: {
          slug: distinct.slug,
          title: 'قیمت معتبر خودکار',
          story: 'پیشنهاد بدون شرط مشتری',
          showCountdown: false,
        },
      },
      owner.id,
    );
    await move(distinct.id, 'PUBLISH_NOW');
    const { body: automaticPage } = await publicPage(distinct.slug).expect(200);
    expect(automaticPage.salesOffer).toMatchObject({ conditions: [], showCountdown: false });
    expect(automaticPage.products.items).toMatchObject([
      {
        slug: other.slug,
        campaignOffer: { price: { regularToman: 500_000, finalToman: 450_000 } },
      },
    ]);
    const overlap =
      'Another sales offer overlaps this period and product scope. Checkout applies the eligible combination.';
    expect((await gate(main.id, 'PUBLISH_NOW')).warnings).not.toContain(overlap);
    await promotions.save(future.id, rule, owner.id);
    await move(future.id, 'PUBLISH_NOW', 400);
    expect((await move(future.id, 'SCHEDULE')).body.status).toBe('SCHEDULED');
    await publicPage(future.slug).expect(404);
    expect(await gate(main.id, 'PUBLISH_NOW')).toMatchObject({
      ready: true,
      blockers: [],
      warnings: [overlap],
    });

    const rev = (await campaigns.detail(main.id, 1)).revision;
    const requestId = randomUUID();
    await http
      .post(`${root}/${main.id}/transitions`)
      .send({ action: 'PUBLISH_NOW', expectedRevision: rev, requestId })
      .expect(403);
    const immediate = await Promise.all([
      move(main.id, 'PUBLISH_NOW', 200, rev, requestId),
      move(main.id, 'PUBLISH_NOW', 200, rev, requestId),
    ]);
    for (const { body } of immediate)
      expect(body).toMatchObject({ status: 'ACTIVE', revision: rev + 1 });
    await http
      .put(`${root}/${main.id}/sales-page`)
      .set('authorization', 'editor')
      .send({ expectedRevision: rev + 1, page: null })
      .expect(409);
    const history = (await campaigns.detail(main.id, 1)).history;
    expect(history[0]).toMatchObject({
      action: 'PUBLISH_NOW',
      actorName: 'مدیر انتشار',
      displayChanges: [
        expect.objectContaining({ label: 'وضعیت', before: 'پیش‌نویس', after: 'فعال' }),
      ],
    });
    expect(history.filter(({ action }) => action === 'PUBLISH_NOW')).toHaveLength(1);
    const { body: shown } = await publicPage(page.slug)
      .expect('Cache-Control', 'no-store')
      .expect(200);
    expect(shown).toMatchObject({
      slug: page.slug,
      title: page.title,
      story: page.story,
      active: true,
      seoMode: 'TEMPORARY',
      media: { id: image.id },
      salesOffer: { showCountdown: true, conditions: ['COUPON', 'MINIMUM'], minimumToman: 700_000 },
    });
    expect(shown.products.items.map(({ slug }: { slug: string }) => slug)).toEqual([ring.slug]);
    expect(shown.products.items[0].campaignOffer?.price ?? null).toBeNull();
    expect(shown.products.items[0].salePriceToman).toBe(500_000);
    await publicPage(page.slug).query({ page: 2 }).expect(404);
    expect((await landings.sitemap()).entries).not.toContainEqual(
      expect.objectContaining({ slug: page.slug }),
    );
    const links = new CampaignLinksService(config, db);
    const link = await links.create({
      destination: `/campaigns/${page.slug}`,
      source: 'email',
      medium: 'owned',
      campaign: 'mcr-t24',
      campaignId: 'mcr-t24-link',
    });
    expect(new URL(link.url).pathname).toBe(`/campaigns/${page.slug}`);
    const fragileProduct = await addProduct('mcr-t24-fragile', 2);
    const fragile = await campaigns.create(
      {
        ...draft,
        slug: 'mcr-t24-fragile-offer',
        productSlugs: [fragileProduct.slug],
        startsTehran: future.startsTehran,
      },
      owner.id,
    );
    await promotions.save(fragile.id, rule, owner.id);
    await landings.saveSalesPage(
      fragile.id,
      {
        expectedRevision: (await campaigns.detail(fragile.id, 1)).revision,
        page: { ...page, slug: fragile.slug },
      },
      owner.id,
    );
    await move(fragile.id, 'SCHEDULE');
    await db.inventory.updateMany({
      where: { variant: { productId: fragileProduct.id } },
      data: { onHand: 0 },
    });
    await campaigns.advance(new Date(now + 2 * hour));
    expect((await campaigns.detail(future.id, 1)).status).toBe('ACTIVE');
    expect(await campaigns.detail(fragile.id, 1)).toMatchObject({
      status: 'PAUSED',
      history: expect.arrayContaining([
        expect.objectContaining({
          action: 'PUBLICATION_BLOCKED',
          snapshot: expect.objectContaining({
            publicationError: 'The sales page has no sellable products.',
          }),
        }),
      ]),
    });
    await publicPage(fragile.slug).expect(404);
    await move(main.id, 'PAUSE');
    await publicPage(page.slug).expect(404);
  } finally {
    await app.close();
    await close();
  }
}, 90_000);
