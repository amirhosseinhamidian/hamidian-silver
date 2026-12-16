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
import { CampaignLandingsService } from '../src/modules/campaigns/campaign-landings.service';
import { CampaignsController } from '../src/modules/campaigns/campaigns.controller';
import { FestivalDesignService } from '../src/modules/campaigns/festival-design.service';
import { festivalThemePresets } from '../src/modules/campaigns/festival-theme';
import { CampaignsService } from '../src/modules/campaigns/campaigns.service';
import type { CampaignTransitionDto } from '../src/modules/campaigns/dto/campaign.dto';
import { CatalogService } from '../src/modules/catalog/catalog.service';
import { PublicMediaUrlService } from '../src/modules/catalog/public-media-url.service';
import { GrowthMeasurementService } from '../src/modules/growth-attribution/growth-measurement.service';
import { PromotionsService } from '../src/modules/promotions/promotions.service';
import { createIsolatedTestDatabase } from './support/isolated-test-database';

it('previews and publishes an active edit, copies settings, and protects used or ended activity', async () => {
  const { db, close } = await createIsolatedTestDatabase();
  const config = new ConfigService({ CAMPAIGN_V2_CHECKOUT_ENABLED: true });
  const media = new PublicMediaUrlService(config);
  const catalog = new CatalogService(db, media);
  const designService = new FestivalDesignService(db, catalog, media);
  const landings = new CampaignLandingsService(db, catalog, media, designService);
  const campaigns = new CampaignsService(db, media, landings, config);
  const module = await Test.createTestingModule({
    controllers: [CampaignsController],
    providers: [
      { provide: CampaignsService, useValue: campaigns },
      { provide: APP_GUARD, useClass: PermissionsGuard },
    ],
  }).compile();
  const app = module.createNestApplication();
  try {
    const owner = await db.user.create({
      data: { phone: '+982100004818', firstName: 'مدیر', lastName: 'آزمایشی' },
    });
    app.use((req: IncomingMessage & { auth?: unknown }, _res: unknown, next: () => void) => {
      req.auth = {
        userId: owner.id,
        permissionCodes:
          req.headers.authorization === 'editor'
            ? ['settings.read', 'settings.write']
            : req.headers.authorization === 'forbidden'
              ? []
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
      data: { code: 'mcr-t18', name: 'انبار آزمون', isDefault: true },
    });
    const product = await db.product.create({
      data: {
        slug: 'mcr-t18-ring',
        name: 'انگشتر آزمون',
        status: 'ACTIVE',
        salePriceToman: 500_000,
        campaignBasePriceToman: 500_000,
        variants: {
          create: {
            sku: 'MCR-T18-RING',
            inventories: { create: { warehouseId: warehouse.id, onHand: 3 } },
          },
        },
      },
    });
    const hour = 3_600_000;
    const now = Date.now();
    const draft = {
      activityVersion: 2 as const,
      name: 'عنوان اولیه',
      goal: 'هدف آزمون',
      message: 'پیام اولیه',
      budgetToman: 0,
      allProducts: true,
      productSlugs: [],
      categorySlugs: [],
      startsTehran: formatTehranDate(new Date(now - hour)),
      endsTehran: formatTehranDate(new Date(now + hour)),
      bannerEnabled: true,
      bannerPriority: 1,
    };
    const festival = await campaigns.create(
      { ...draft, slug: 'mcr-t18-festival', kind: 'FESTIVAL' },
      owner.id,
    );
    const path = `${root}/${festival.id}`;
    const gate = (id: string, action: string) =>
      http.get(`${root}/${id}/publication-gate`).query({ action });
    const missing = await gate(festival.id, 'APPROVE')
      .expect('Cache-Control', 'private, no-store')
      .expect(200);
    expect(missing.body).toMatchObject({
      revision: 1,
      ready: false,
      blockers: [expect.stringContaining('landing')],
      festivalIssues: [
        { step: 'landing', severity: 'BLOCKER', message: expect.stringContaining('landing') },
      ],
    });
    await landings.save(
      festival.id,
      {
        expectedRevision: festival.revision,
        slug: festival.slug,
        seoMode: 'RECURRING',
        title: 'عنوان صفحهٔ جشنواره',
        story: 'معرفی جشنواره',
        collectionMode: 'MANUAL',
        manualProductSlugs: [product.slug],
        placements: [
          {
            slot: 'NAVIGATION',
            priority: 1,
            startsTehran: formatTehranDate(new Date(now - hour / 2)),
          },
        ],
        filters: {},
      },
      owner.id,
    );
    const theme = festivalThemePresets[0].theme;
    const validDesign = {
      schemaVersion: 1,
      theme: { ...theme },
      sections: [
        { kind: 'PRODUCTS', enabled: true, title: 'محصولات', layout: 'GRID' },
        {
          kind: 'COUNTDOWN',
          enabled: true,
          title: 'شمارش معکوس',
          layout: 'STRIP',
          startsTehran: formatTehranDate(new Date(now - 0.75 * hour)),
          endsTehran: formatTehranDate(new Date(now - 0.25 * hour)),
        },
      ],
    };
    const placementWhere = { campaignId: festival.id, slot: 'NAVIGATION' as const };
    await db.campaignLanding.update({
      where: { campaignId: festival.id },
      data: {
        design: { ...validDesign, theme: { ...theme, foreground: theme.background }, sections: [] },
      },
    });
    await db.campaignPlacement.updateMany({
      where: placementWhere,
      data: { startsAt: new Date(now - 2 * hour) },
    });
    await db.product.update({ where: { id: product.id }, data: { salePriceToman: 0 } });
    const blocked = await gate(festival.id, 'APPROVE').expect(200);
    expect(blocked.body).toMatchObject({
      revision: 2,
      ready: false,
      festivalIssues: [
        {
          step: 'placements',
          severity: 'BLOCKER',
          message: expect.stringContaining('Banner times'),
        },
        { step: 'theme', severity: 'BLOCKER', message: expect.stringContaining('contrasts') },
        { step: 'landing', severity: 'BLOCKER', message: expect.stringContaining('product list') },
        {
          step: 'products',
          severity: 'BLOCKER',
          message: expect.stringContaining('sellable products'),
        },
      ],
    });
    const approve = (expectedRevision: number) =>
      http.post(`${path}/transitions`).set('authorization', 'editor').send({
        action: 'APPROVE',
        requestId: randomUUID(),
        expectedRevision,
      });
    await approve(blocked.body.revision).expect(400);
    await expect(campaigns.detail(festival.id, 1)).resolves.toMatchObject({
      status: 'DRAFT',
      revision: 2,
    });
    await db.campaignLanding.update({
      where: { campaignId: festival.id },
      data: { design: validDesign },
    });
    await db.campaignPlacement.updateMany({
      where: placementWhere,
      data: { startsAt: new Date(now - hour / 2) },
    });
    await db.product.update({ where: { id: product.id }, data: { salePriceToman: 500_000 } });
    await approve(1).expect(409);
    const marketing = await campaigns.create(
      {
        ...draft,
        slug: 'mcr-t27-marketing',
        kind: 'MARKETING',
        channel: 'email',
        bannerEnabled: false,
        bannerPriority: 0,
        startsTehran: formatTehranDate(new Date(now + 4 * hour)),
        endsTehran: formatTehranDate(new Date(now + 5 * hour)),
        marketing: { destinationPath: '/products', relatedFestivalId: festival.id },
      },
      owner.id,
    );
    await expect(gate(festival.id, 'APPROVE').expect(200)).resolves.toMatchObject({
      body: {
        revision: 2,
        ready: true,
        blockers: [],
        festivalIssues: [
          {
            step: 'marketing',
            severity: 'WARNING',
            message: 'A linked activity has no remaining time within the festival window.',
          },
        ],
      },
    });
    const move = async (id: string, action: CampaignTransitionDto['action']) =>
      campaigns.transition(
        id,
        {
          action,
          requestId: randomUUID(),
          expectedRevision: (await campaigns.detail(id, 1)).revision,
        },
        owner.id,
      );
    await move(festival.id, 'APPROVE');
    await move(festival.id, 'PUBLISH_NOW');
    const edit = {
      expectedRevision: 4,
      name: 'عنوان منتشرشده',
      goal: 'هدف آزمون',
      message: 'پیام تازه',
    };
    const previewPath = `${path}/live-edit/preview`;
    const editPath = `${path}/live-edit`;
    await http.post(previewPath).send(edit).expect(403);
    await http.patch(editPath).send(edit).expect(403);
    const preview = await http
      .post(previewPath)
      .set('authorization', 'editor')
      .send(edit)
      .expect(200);
    expect(preview.body.changes).toEqual([
      { field: 'name', before: draft.name, after: edit.name },
      { field: 'message', before: draft.message, after: edit.message },
    ]);
    await expect(campaigns.detail(festival.id, 1)).resolves.toMatchObject({
      name: draft.name,
      revision: 4,
    });
    const command = {
      ...edit,
      previewFingerprint: preview.body.previewFingerprint,
      reason: 'اصلاح متن کمپین',
      requestId: randomUUID(),
    };
    await http
      .patch(editPath)
      .set('authorization', 'editor')
      .send({ ...command, name: 'تغییر تأییدنشده' })
      .expect(409);
    const apply = () => http.patch(editPath).set('authorization', 'editor').send(command);
    const edited = await Promise.all([apply(), apply()]);
    expect(edited.map(({ status, body }) => [status, body.revision])).toEqual([
      [200, 5],
      [200, 5],
    ]);
    await http.post(previewPath).set('authorization', 'editor').send(edit).expect(409);
    const live = await campaigns.detail(festival.id, 1);
    expect(live).toMatchObject({
      trackingId: expect.any(String),
      revision: 5,
      name: edit.name,
      status: 'ACTIVE',
    });
    expect(live.history.filter(({ action }) => action === 'LIVE_EDIT')).toHaveLength(1);
    expect(live.history[0]).toMatchObject({
      actorName: 'مدیر آزمایشی',
      snapshot: { changes: preview.body.changes, reason: command.reason },
      displayChanges: [
        { label: 'نام', before: draft.name, after: edit.name },
        { label: 'توضیحات یا پیام', before: draft.message, after: edit.message },
      ],
    });
    await expect(landings.publicLanding(festival.slug, 1)).resolves.toMatchObject({
      publicationVersion: 5,
      title: 'عنوان صفحهٔ جشنواره',
      active: true,
    });
    await expect(landings.placement('NAVIGATION', undefined)).resolves.toMatchObject({
      banner: { message: edit.message },
    });

    const copy = {
      expectedRevision: 5,
      requestId: randomUUID(),
      startsTehran: formatTehranDate(new Date(now + 2 * hour)),
      endsTehran: formatTehranDate(new Date(now + 3 * hour)),
    };
    await http.post(`${path}/copy`).send(copy).expect(403);
    const copyFestival = (input = copy) =>
      http.post(`${path}/copy`).set('authorization', 'editor').send(input);
    await copyFestival({
      ...copy,
      endsTehran: formatTehranDate(new Date(now + 2.25 * hour)),
    }).expect(400);
    await db.product.update({ where: { id: product.id }, data: { salePriceToman: 0 } });
    await copyFestival().expect(400);
    await expect(db.campaign.count({ where: { kind: 'FESTIVAL' } })).resolves.toBe(1);
    await db.product.update({ where: { id: product.id }, data: { salePriceToman: 500_000 } });
    const [copied, retried] = await Promise.all([
      copyFestival().expect(201),
      copyFestival().expect(201),
    ]);
    expect(retried.body).toEqual(copied.body);
    const copiedId: string = copied.body.id;
    await expect(
      db.campaignLanding.findUnique({ where: { campaignId: copiedId } }),
    ).resolves.toMatchObject({
      publication: null,
      design: {
        ...validDesign,
        sections: [
          validDesign.sections[0],
          {
            ...validDesign.sections[1],
            startsTehran: formatTehranDate(new Date(now + 2.25 * hour)),
            endsTehran: formatTehranDate(new Date(now + 2.75 * hour)),
          },
        ],
      },
    });
    await expect(db.campaign.count({ where: { relatedFestivalId: copiedId } })).resolves.toBe(0);
    await expect(db.campaign.findUnique({ where: { id: marketing.id } })).resolves.toMatchObject({
      status: 'DRAFT',
      relatedFestivalId: festival.id,
    });
    const fresh = await campaigns.detail(copiedId, 1);
    expect(fresh).toMatchObject({
      status: 'DRAFT',
      revision: 1,
      message: edit.message,
      archivedAt: null,
    });
    expect(fresh.trackingId).not.toBe(live.trackingId);
    expect(fresh.slug).not.toBe(live.slug);
    expect(fresh.history.map(({ action }) => action)).toEqual(['COPY_DRAFT']);
    await expect(landings.editor(copiedId)).resolves.toMatchObject({
      landing: {
        title: 'عنوان صفحهٔ جشنواره',
        manualProductSlugs: [product.slug],
        placements: [
          {
            slot: 'NAVIGATION',
            startsTehran: formatTehranDate(new Date(now + 2.5 * hour)),
          },
        ],
      },
    });
    await expect(landings.publicLanding(fresh.slug, 1)).rejects.toThrow('not found');
    const early = await gate(copiedId, 'PUBLISH_NOW').expect(200);
    expect(early.body.ready).toBe(false);
    await move(copiedId, 'APPROVE');
    const upcoming = await gate(copiedId, 'PUBLISH_NOW').expect(200);
    expect(upcoming.body.blockers).toEqual(['The campaign start time has not arrived.']);

    const sales = await campaigns.create(
      {
        ...draft,
        slug: 'mcr-t18-offer',
        managementPurpose: 'SALES',
        salesFestivalId: festival.id,
        bannerEnabled: false,
        bannerPriority: 0,
        budgetToman: 100_000,
      },
      owner.id,
    );
    const offerPath = `${root}/${sales.id}`;
    const rule = {
      kind: 'PERCENT' as const,
      value: 1000,
      minSubtotalToman: 0,
      maxDiscountToman: 75_000,
      maxDiscountBps: 5000,
      priority: 1,
      bundleProductSlugs: [],
      expectedVersion: 0,
      v2Policy: { scopeMode: 'DYNAMIC' as const },
    };
    await new PromotionsService(db, config).save(sales.id, rule, owner.id);
    await db.campaignQuota.create({
      data: { campaignId: sales.id, productId: product.id, limit: 3, manualSold: 1 },
    });
    const sourceHistory = await campaigns.detail(sales.id, 1);
    const salesCopyResponse = await http
      .post(`${offerPath}/copy`)
      .set('authorization', 'editor')
      .send({ ...copy, expectedRevision: sourceHistory.revision })
      .expect(201);
    const salesCopyId = salesCopyResponse.body.id;
    await expect(
      db.campaignQuota.findFirst({ where: { campaignId: salesCopyId } }),
    ).resolves.toMatchObject({ limit: 3, manualSold: 0, revision: 1 });
    await expect(
      db.campaignPromotion.findUnique({ where: { campaignId: salesCopyId } }),
    ).resolves.toMatchObject({ version: 1, value: rule.value });
    await expect(
      db.campaignOfferCommitment.count({ where: { campaignId: salesCopyId } }),
    ).resolves.toBe(0);
    await http
      .delete(`${root}/${salesCopyId}`)
      .set('authorization', 'editor')
      .send({ expectedRevision: 1, requestId: randomUUID(), reason: 'آزمون وابستگی' })
      .expect(409);
    await move(sales.id, 'APPROVE');
    await move(sales.id, 'END');
    await expect(move(sales.id, 'ARCHIVE')).resolves.toMatchObject({
      status: 'ENDED',
      archivedAt: expect.any(String),
    });
    await expect(move(sales.id, 'REOPEN')).rejects.toThrow('unavailable');
    const archivedGate = await gate(sales.id, 'APPROVE').expect(200);
    expect(archivedGate.body.ready).toBe(false);
    await expect(
      db.campaignPromotion.findUnique({ where: { campaignId: sales.id } }),
    ).resolves.toMatchObject({ value: rule.value });
    const clean = await campaigns.create(
      {
        ...draft,
        slug: 'mcr-t20-unused',
        managementPurpose: 'SALES',
        bannerEnabled: false,
        bannerPriority: 0,
      },
      owner.id,
    );
    const managementQuery = { view: 'sales', management: '1' };
    const list = await http.get(root).query(managementQuery).expect(200);
    expect(list.body.counts).toEqual({ total: 3, active: 0, drafts: 2 });
    expect(list.body.items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: clean.id, mayDiscardDraft: true }),
        expect.objectContaining({ id: salesCopyId, mayDiscardDraft: false }),
        expect.objectContaining({ id: sales.id, status: 'ENDED', mayDiscardDraft: false }),
      ]),
    );
    const onlyDrafts = await http
      .get(root)
      .query({ ...managementQuery, status: 'DRAFT' })
      .expect(200);
    expect(onlyDrafts.body.counts).toEqual({ total: 2, active: 0, drafts: 2 });
    const emptyPage = await http
      .get(root)
      .query({ ...managementQuery, page: 2 })
      .expect(200);
    expect(emptyPage.body).toMatchObject({
      counts: list.body.counts,
      items: [],
      page: 2,
      hasMore: false,
    });
    const tracked = await campaigns.detail(clean.id, 1);
    await new GrowthMeasurementService(db).record({
      id: randomUUID(),
      visitId: randomUUID(),
      stage: 'view_item',
      device: 'desktop',
      campaignId: tracked.trackingId,
      campaign: tracked.trackingLabel,
      source: 'test',
      medium: 'email',
      productSlugs: [product.slug],
    });
    const used = await http
      .get(root)
      .query({ ...managementQuery, status: 'DRAFT' })
      .expect(200);
    expect(used.body.items).toContainEqual(
      expect.objectContaining({ id: clean.id, mayDiscardDraft: false }),
    );
    await http
      .delete(`${root}/${clean.id}`)
      .set('authorization', 'editor')
      .send({ expectedRevision: 1, requestId: randomUUID(), reason: 'آزمون استفاده از پیش‌نویس' })
      .expect(409);
    const legacy = await http.get(root).query({ view: 'sales' }).expect(200);
    expect(legacy.body).not.toHaveProperty('counts');
    expect(legacy.body.items[0]).not.toHaveProperty('mayDiscardDraft');

    await db.campaign.update({
      where: { id: copiedId },
      data: {
        status: 'PAUSED',
        revision: { increment: 1 },
        revisions: {
          create: { version: 3, action: 'PUBLICATION_BLOCKED', snapshot: {} },
        },
      },
    });
    const overviewQuery = {
      fromTehran: formatTehranDate(new Date(now - 13 * hour)),
      toTehran: formatTehranDate(new Date(now + 13 * hour)),
    };
    await http
      .get(`${root}/overview`)
      .query(overviewQuery)
      .set('authorization', 'forbidden')
      .expect(403);
    const overview = await http
      .get(`${root}/overview`)
      .query(overviewQuery)
      .expect('Cache-Control', 'private, no-store')
      .expect(200);
    expect(overview.body.activities).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: festival.id,
          related: expect.arrayContaining([expect.objectContaining({ id: sales.id })]),
        }),
        expect.objectContaining({
          id: sales.id,
          related: [expect.objectContaining({ id: festival.id })],
        }),
      ]),
    );
    expect(new Set(overview.body.activities.map(({ id }: { id: string }) => id)).size).toBe(
      overview.body.activities.length,
    );
    expect(overview.body.alerts.slice(0, 2)).toMatchObject([
      { kind: 'PUBLICATION_BLOCKED', activity: { id: copiedId } },
      { kind: 'ENDING_SOON', activity: { id: festival.id } },
    ]);
    expect(overview.body.recentlyEnded).toContainEqual(
      expect.objectContaining({ activity: expect.objectContaining({ id: sales.id }) }),
    );
    const filteredOverview = await http
      .get(`${root}/overview`)
      .query({ ...overviewQuery, view: 'sales', status: 'ENDED' })
      .expect(200);
    expect(filteredOverview.body.activities).toMatchObject([{ id: sales.id }]);
  } finally {
    await app.close();
    await close();
  }
});
