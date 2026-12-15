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
import { CampaignsController } from '../src/modules/campaigns/campaigns.controller';
import { CampaignsService } from '../src/modules/campaigns/campaigns.service';
import { PublicMediaUrlService } from '../src/modules/catalog/public-media-url.service';
import { CampaignLinksService } from '../src/modules/growth-attribution/campaign-links.service';
import { GiftPerformanceService } from '../src/modules/growth-attribution/gift-performance.service';
import { GrowthAttributionController } from '../src/modules/growth-attribution/growth-attribution.controller';
import { GrowthDashboardService } from '../src/modules/growth-attribution/growth-dashboard.service';
import { GrowthMeasurementService } from '../src/modules/growth-attribution/growth-measurement.service';
import { GrowthRevenueService } from '../src/modules/growth-attribution/growth-revenue.service';
import { createIsolatedTestDatabase } from './support/isolated-test-database';

it('manages a dedicated marketing draft and distinguishes absent, zero and recorded costs', async () => {
  const { db, close } = await createIsolatedTestDatabase();
  const campaigns = new CampaignsService(db, new PublicMediaUrlService(new ConfigService()));
  const dashboard = new GrowthDashboardService(db);
  const module = await Test.createTestingModule({
    controllers: [CampaignsController, GrowthAttributionController],
    providers: [
      { provide: CampaignsService, useValue: campaigns },
      { provide: GrowthDashboardService, useValue: dashboard },
      { provide: CampaignLinksService, useValue: {} },
      { provide: GiftPerformanceService, useValue: {} },
      { provide: GrowthMeasurementService, useValue: {} },
      { provide: GrowthRevenueService, useValue: {} },
      { provide: APP_GUARD, useClass: PermissionsGuard },
    ],
  }).compile();
  const app = module.createNestApplication();
  try {
    const owner = await db.user.create({ data: { phone: '+982100004814' } });
    app.use((req: IncomingMessage & { auth?: unknown }, _res: unknown, next: () => void) => {
      req.auth = {
        userId: owner.id,
        permissionCodes:
          req.headers.authorization === 'finance'
            ? ['settings.read', 'settings.write', 'finance.read', 'finance.write']
            : ['settings.read'],
      };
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
    await app.listen(0, '127.0.0.1');
    const http = request(await app.getUrl());
    const now = new Date();
    const root = '/api/v1/campaigns';
    const draft = {
      name: 'بازاریابی آزمون',
      kind: 'MARKETING',
      activityVersion: 2,
      channel: 'organic',
      budgetToman: 0,
      allProducts: true,
      productSlugs: [],
      categorySlugs: [],
      startsTehran: formatTehranDate(new Date(+now - 3_600_000)),
      endsTehran: formatTehranDate(new Date(+now + 3_600_000)),
      marketing: { destinationPath: '/products' },
      bannerEnabled: false,
      bannerPriority: 0,
    };
    const post = () => http.post(root).set('authorization', 'finance');
    await post()
      .send({ ...draft, slug: 'bad-channel', channel: 'email,organic' })
      .expect(400);
    await post()
      .send({
        ...draft,
        slug: 'bad-destination',
        marketing: { destinationPath: '/products?page=2' },
      })
      .expect(400);
    await post()
      .send({ ...draft, slug: 'bad-text', goal: null })
      .expect(400);
    await post()
      .send({ ...draft, slug: 'bad-festival', kind: 'FESTIVAL', marketing: undefined })
      .expect(400);
    const { body: campaign } = await post()
      .send({ ...draft, slug: 'mcr-t14-cost' })
      .expect(201);
    const detail = await campaigns.detail(campaign.id, 1);
    expect(detail).toMatchObject({
      activityRole: 'MARKETING',
      activityVersion: 2,
      goal: '',
      message: '',
      budgetToman: 0,
      plannedChannelCostToman: 0,
      marketing: {
        destinationPath: '/products',
        relatedFestivalId: null,
        relatedSalesCampaignId: null,
      },
    });
    const report = `/api/v1/growth-attribution/dashboard/campaigns/${detail.trackingId}`;
    const day = now.toISOString().slice(0, 10);
    const period = { from: day, to: day, page: 1 };
    const oldRequest = await http
      .get(report)
      .set('authorization', 'finance')
      .query({
        ...period,
        sort: 'purchases',
        compare: false,
        costPage: 1,
      })
      .expect(400);
    expect(oldRequest.body.message).toEqual(
      expect.arrayContaining([
        'property sort should not exist',
        'property compare should not exist',
        'property costPage should not exist',
      ]),
    );
    await http.get(report).query(period).expect(403);
    const valid = await http.get(report).set('authorization', 'finance').query(period).expect(200);
    expect(valid.body.budget).toMatchObject({
      plannedChannelCostToman: 0,
      lifetimeMediaSpendToman: null,
    });
    const costsEndpoint = '/api/v1/growth-attribution/dashboard/costs';
    const zero = {
      id: randomUUID(),
      campaignId: detail.trackingId,
      source: 'google',
      medium: 'organic',
      day,
      amountToman: 0,
    };
    await http.post(costsEndpoint).send(zero).expect(403);
    await http.post(costsEndpoint).set('authorization', 'finance').send(zero).expect(201);
    await http.post(costsEndpoint).set('authorization', 'finance').send(zero).expect(201);
    const zeroResult = await http
      .get(report)
      .set('authorization', 'finance')
      .query(period)
      .expect(200);
    expect(zeroResult.body.budget.lifetimeMediaSpendToman).toBe(0);
    expect(zeroResult.body.totals.recordedSpendToman).toBe(0);
    await http
      .post(costsEndpoint)
      .set('authorization', 'finance')
      .send({ ...zero, id: randomUUID(), amountToman: 25_000 })
      .expect(201);
    const costResult = await http
      .get(report)
      .set('authorization', 'finance')
      .query(period)
      .expect(200);
    expect(costResult.body.budget.lifetimeMediaSpendToman).toBe(25_000);
    expect(await db.growthCampaignCost.count()).toBe(2);

    const discard = { expectedRevision: 1, requestId: randomUUID(), reason: 'آزمون کنارگذاری' };
    await http
      .delete(`${root}/${campaign.id}`)
      .set('authorization', 'finance')
      .send(discard)
      .expect(409);
    const { body: independent } = await post()
      .send({ ...draft, slug: 'mcr-t14-independent' })
      .expect(201);
    const { body: linked } = await post()
      .send({
        ...draft,
        slug: 'mcr-t14-festival',
        kind: 'FESTIVAL',
        marketing: undefined,
        goal: 'هدف آزمون',
        message: 'آزمون',
      })
      .expect(201);
    const { body: copy } = await post()
      .send({
        ...draft,
        slug: 'mcr-t14-linked',
        marketing: { ...draft.marketing, relatedFestivalId: linked.id },
      })
      .expect(201);
    const linkedDiscard = await http
      .delete(`${root}/${copy.id}`)
      .set('authorization', 'finance')
      .send(discard);
    expect({ status: linkedDiscard.status, body: linkedDiscard.body }).toMatchObject({
      status: 409,
    });
    await http
      .patch(`${root}/${copy.id}`)
      .set('authorization', 'finance')
      .send({
        ...draft,
        kind: undefined,
        activityVersion: undefined,
        expectedRevision: 1,
        marketing: { ...draft.marketing, relatedFestivalId: null },
      })
      .expect(200);
    const safeDiscard = { ...discard, expectedRevision: 2 };
    await http.delete(`${root}/${copy.id}`).send(safeDiscard).expect(403);
    await http
      .delete(`${root}/${copy.id}`)
      .set('authorization', 'finance')
      .send(safeDiscard)
      .expect(200);
    await http
      .delete(`${root}/${copy.id}`)
      .set('authorization', 'finance')
      .send(safeDiscard)
      .expect(200);
    await expect(campaigns.detail(linked.id, 1)).resolves.toMatchObject({ status: 'DRAFT' });
    const discardDetail = await campaigns.detail(copy.id, 1);
    expect(discardDetail.trackingId).not.toBe(detail.trackingId);
    await http
      .post(costsEndpoint)
      .set('authorization', 'finance')
      .send({ ...zero, id: randomUUID(), campaignId: discardDetail.trackingId })
      .expect(409);
    await http
      .post(costsEndpoint)
      .set('authorization', 'finance')
      .send({
        ...zero,
        id: randomUUID(),
        campaignId: (await campaigns.detail(linked.id, 1)).trackingId,
      })
      .expect(400);
    const transition = (action: string, expectedRevision: number) =>
      http
        .post(`${root}/${independent.id}/transitions`)
        .set('authorization', 'finance')
        .send({ action, expectedRevision, requestId: randomUUID() });
    await transition('ARCHIVE', 1).expect(409);
    await transition('APPROVE', 1).expect(200);
    const published = await transition('PUBLISH_NOW', 2).expect(200);
    expect(published.body).toMatchObject({ status: 'ACTIVE', revision: 3 });
    await transition('END', 3).expect(200);
    const archived = await transition('ARCHIVE', 4).expect(200);
    expect(archived.body).toMatchObject({ status: 'ENDED', archivedAt: expect.any(String) });
    const rows = await http.get(root).query({ view: 'marketing' }).expect(200);
    expect(rows.body.items.map(({ id }: { id: string }) => id).sort()).toEqual(
      [campaign.id, independent.id].sort(),
    );

    const { body: concurrent } = await post()
      .send({ ...draft, slug: 'mcr-t14-concurrent' })
      .expect(201);
    const concurrentCost = {
      ...zero,
      id: randomUUID(),
      campaignId: (await campaigns.detail(concurrent.id, 1)).trackingId,
    };
    const [costWrite, discardWrite] = await Promise.allSettled([
      dashboard.recordCost(concurrentCost),
      campaigns.discardDraft(concurrent.id, { ...discard, requestId: randomUUID() }, owner.id),
    ]);
    expect([costWrite.status, discardWrite.status].sort()).toEqual(['fulfilled', 'rejected']);
    const rejected = costWrite.status === 'rejected' ? costWrite : discardWrite;
    expect(rejected).toMatchObject({ reason: { status: 409 } });
    const storedCost = await db.growthCampaignCost.findUnique({ where: { id: concurrentCost.id } });
    expect(storedCost?.amountToman ?? null).toBe(costWrite.status === 'fulfilled' ? 0 : null);
    await expect(campaigns.detail(concurrent.id, 1)).resolves.toMatchObject({
      status: discardWrite.status === 'fulfilled' ? 'ENDED' : 'DRAFT',
    });
  } finally {
    await app.close();
    await close();
  }
});
