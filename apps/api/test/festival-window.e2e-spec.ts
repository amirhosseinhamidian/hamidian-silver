import { ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { ScheduleModule } from '@nestjs/schedule';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';
import request from 'supertest';
import { configureApiRouting } from '../src/app.setup';
import { PermissionsGuard } from '../src/modules/authorization/permissions.guard';
import { formatTehranDate } from '../src/modules/campaigns/campaign-calendar';
import { CampaignLandingsController } from '../src/modules/campaigns/campaign-landings.controller';
import { CampaignLandingsService } from '../src/modules/campaigns/campaign-landings.service';
import type { CampaignAction } from '../src/modules/campaigns/campaign-lifecycle';
import { CampaignPublisher } from '../src/modules/campaigns/campaign-publisher';
import { CampaignsController } from '../src/modules/campaigns/campaigns.controller';
import { CampaignsService } from '../src/modules/campaigns/campaigns.service';
import { CatalogService } from '../src/modules/catalog/catalog.service';
import { PublicMediaUrlService } from '../src/modules/catalog/public-media-url.service';
import { CampaignLinksService } from '../src/modules/growth-attribution/campaign-links.service';
import { createIsolatedTestDatabase } from './support/isolated-test-database';

it('reserves one festival across slugs and recovers publication and expiry at Tehran boundaries', async () => {
  const { db, close } = await createIsolatedTestDatabase();
  const config = new ConfigService();
  const media = new PublicMediaUrlService(config);
  const landings = new CampaignLandingsService(db, new CatalogService(db, media), media);
  const campaigns = new CampaignsService(db, media, landings);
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
    const owner = await db.user.create({ data: { phone: '+982100004816' } });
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
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.listen(0, '127.0.0.1');
    const http = request(await app.getUrl());
    const root = '/api/v1/campaigns';
    const warehouse = await db.warehouse.create({
      data: { code: 'mcr-t16', name: 'انبار آزمون', isDefault: true },
    });
    const product = await db.product.create({
      data: {
        slug: 'mcr-t16-ring',
        name: 'انگشتر آزمون',
        status: 'ACTIVE',
        salePriceToman: 500_000,
        variants: {
          create: {
            sku: 'MCR-T16-RING',
            inventories: { create: { warehouseId: warehouse.id, onHand: 3 } },
          },
        },
      },
    });
    const minute = 60_000;
    const now = new Date();
    const currentMinute = Math.floor(+now / minute) * minute;
    const start = new Date(currentMinute - 3 * minute);
    const boundary = new Date(currentMinute + 30 * minute);
    const end = new Date(+boundary + 20 * minute);

    async function festival(slug: string, startsAt: Date, endsAt: Date, landingSlug = slug) {
      const campaign = await campaigns.create(
        {
          kind: 'FESTIVAL',
          activityVersion: 2,
          slug,
          name: 'جشنوارهٔ آزمایشی',
          goal: 'بررسی زمان انتشار',
          message: 'محصولات جشنواره',
          budgetToman: 0,
          allProducts: true,
          productSlugs: [],
          categorySlugs: [],
          startsTehran: formatTehranDate(startsAt),
          endsTehran: formatTehranDate(endsAt),
          bannerEnabled: true,
          bannerPriority: 1,
        },
        owner.id,
      );
      const saved = await landings.save(
        campaign.id,
        {
          slug: landingSlug,
          title: campaign.name,
          story: 'معرفی جشنواره',
          seoMode: 'RECURRING',
          collectionMode: 'MANUAL',
          manualProductSlugs: [product.slug],
          filters: { minimumQuantity: 1 },
          placements: [{ slot: 'NAVIGATION', priority: 1 }],
          expectedRevision: campaign.revision,
        },
        owner.id,
      );
      return { ...campaign, revision: saved.revision };
    }

    const transition = (
      id: string,
      action: CampaignAction,
      expectedRevision: number,
      actor = 'editor',
      requestId = randomUUID(),
    ) =>
      http
        .post(`${root}/${id}/transitions`)
        .set('authorization', actor)
        .send({ action, expectedRevision, requestId });

    const first = await festival('mcr-t16-first', start, boundary);
    const second = await festival('mcr-t16-second', start, boundary);
    expect(first).toMatchObject({
      startsAt: start.toISOString(),
      endsAt: boundary.toISOString(),
      startsTehran: formatTehranDate(start),
    });
    await transition(first.id, 'APPROVE', first.revision, 'reader').expect(403);
    const approvals = [first, second].map((campaign) => ({ campaign, requestId: randomUUID() }));
    const outcomes = await Promise.all(
      approvals.map(async ({ campaign, requestId }) => ({
        campaign,
        requestId,
        result: await transition(campaign.id, 'APPROVE', campaign.revision, 'editor', requestId),
      })),
    );
    expect(outcomes.map(({ result }) => result.status).sort()).toEqual([200, 409]);
    const accepted = outcomes.find(({ result }) => result.status === 200)!;
    const conflicted = outcomes.find(({ result }) => result.status === 409)!;
    const winner = accepted.campaign;
    const loser = conflicted.campaign;
    expect(conflicted.result.body.message).toMatch(/Another festival/);
    expect((await campaigns.detail(loser.id, 1)).revision).toBe(loser.revision);
    await transition(winner.id, 'APPROVE', winner.revision, 'editor', accepted.requestId).expect(
      200,
    );
    await transition(winner.id, 'PUBLISH_NOW', winner.revision + 1, 'reader').expect(403);
    const scheduled = await transition(winner.id, 'SCHEDULE', winner.revision + 1).expect(200);
    expect(scheduled.body.status).toBe('SCHEDULED');

    const next = await festival('mcr-t16-boundary', boundary, end);
    await transition(next.id, 'APPROVE', next.revision).expect(200);
    await transition(next.id, 'PUBLISH_NOW', next.revision + 1).expect(400);
    await transition(next.id, 'SCHEDULE', next.revision + 1).expect(200);
    const missed = await festival('mcr-t16-missed', new Date(+start - 4 * minute), start);
    await db.campaign.update({ where: { id: missed.id }, data: { status: 'SCHEDULED' } });

    await http.get(`${root}/public/landing/${winner.slug}`).expect(404);
    const restartedService = new CampaignsService(db, media, landings);
    const restarted = await Test.createTestingModule({
      imports: [ScheduleModule.forRoot()],
      providers: [CampaignPublisher, { provide: CampaignsService, useValue: restartedService }],
    }).compile();
    try {
      await restarted.init();
      const deadline = Date.now() + 5000;
      while (Date.now() < deadline) {
        const [live, expired] = await Promise.all([
          campaigns.detail(winner.id, 1),
          campaigns.detail(missed.id, 1),
        ]);
        if (live.status === 'ACTIVE' && expired.status === 'ENDED') break;
        await delay(20);
      }
      const live = await campaigns.detail(winner.id, 1);
      expect(live.status).toBe('ACTIVE');
      expect(live.history.filter(({ action }) => action === 'PUBLISH')).toHaveLength(1);
      const expired = await campaigns.detail(missed.id, 1);
      expect(expired.status).toBe('ENDED');
      expect(expired.history.map(({ action }) => action)).toEqual([
        'EXPIRE',
        'LANDING_EDIT',
        'CREATE',
      ]);
    } finally {
      await restarted.close();
    }
    const liveResponse = await http
      .get(`${root}/public/landing/${winner.slug}`)
      .expect('Cache-Control', 'no-store')
      .expect(200);
    expect(liveResponse.body.active).toBe(true);

    await db.campaign.update({ where: { id: loser.id }, data: { status: 'SCHEDULED' } });
    expect(await Promise.all([campaigns.advance(now), restartedService.advance(now)])).toContain(1);
    const blocked = await campaigns.detail(loser.id, 1);
    expect(blocked.status).toBe('PAUSED');
    expect(blocked.history[0]).toMatchObject({
      action: 'PUBLICATION_BLOCKED',
      snapshot: { publicationError: expect.stringContaining('Another festival') },
    });
    await expect(restartedService.advance(now)).resolves.toBe(0);

    // Historical records imported with an already-active overlap remain auditable.
    await db.campaign.update({
      where: { id: loser.id },
      data: { status: 'ACTIVE', startsAt: new Date(+start + minute) },
    });
    await expect(campaigns.publicActivity(now)).resolves.toMatchObject({ activeIds: [loser.id] });
    await http.get(`${root}/public/landing/${winner.slug}`).expect(404);
    await http.get(`${root}/public/landing/${loser.slug}`).expect(200);
    await expect(landings.placement('NAVIGATION', undefined, now)).resolves.toMatchObject({
      campaignId: loser.id,
    });
    await expect(
      new CampaignLinksService(config, db).create({
        destination: `/campaigns/${winner.slug}`,
        campaignId: 'mcr-t16-visibility',
        campaign: 'mcr-t16-visibility',
        source: 'newsletter',
        medium: 'email',
      }),
    ).rejects.toThrow('available campaign destination');

    await expect(campaigns.publicActivity(boundary)).resolves.toEqual({ activeIds: [] });
    await expect(restartedService.advance(boundary)).resolves.toBe(3);
    await expect(campaigns.publicActivity(boundary)).resolves.toMatchObject({
      activeIds: [next.id],
    });
    await expect(landings.publicLanding(winner.slug, 1, boundary)).resolves.toMatchObject({
      active: false,
      ctaPath: '/products',
    });
    await expect(landings.sitemap(boundary)).resolves.toEqual({ entries: [] });
    await expect(restartedService.advance(boundary)).resolves.toBe(0);

    const stale = await festival(
      'mcr-t16-stale',
      new Date(+start - 4 * minute),
      new Date(+start + minute),
      'mcr-t16-reused-page',
    );
    const replacement = await festival(
      'mcr-t16-replacement',
      start,
      boundary,
      'mcr-t16-reused-page',
    );
    await db.campaign.update({ where: { id: stale.id }, data: { status: 'ACTIVE' } });
    await transition(replacement.id, 'APPROVE', replacement.revision).expect(200);
    await transition(replacement.id, 'PUBLISH_NOW', replacement.revision + 1).expect(200);
    await expect(campaigns.publicActivity(new Date())).resolves.toMatchObject({
      activeIds: [replacement.id],
    });
  } finally {
    await app.close();
    await close();
  }
});
