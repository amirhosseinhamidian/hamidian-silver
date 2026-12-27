import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import type { NextFunction, Request, Response } from 'express';
import request from 'supertest';
import type { App } from 'supertest/types';
import { configureApp } from '../src/app.setup';
import type { RequestWithAuth } from '../src/modules/authorization/authorization.types';
import { PermissionsGuard } from '../src/modules/authorization/permissions.guard';
import { PERMISSION_CODES } from '../src/modules/authorization/rbac.constants';
import { CatalogMediaService } from '../src/modules/catalog/catalog-media.service';
import { CatalogService } from '../src/modules/catalog/catalog.service';
import { PublicMediaUrlService } from '../src/modules/catalog/public-media-url.service';
import { GuideController } from '../src/modules/guide/guide.controller';
import { GuideService } from '../src/modules/guide/guide.service';
import { ContentPagesService } from '../src/modules/site-settings/content-pages.service';
import { GiftFinderSettingsService } from '../src/modules/site-settings/gift-finder-settings.service';
import { HomepageService } from '../src/modules/site-settings/homepage.service';
import { SiteSettingsController } from '../src/modules/site-settings/site-settings.controller';
import { SiteSettingsService } from '../src/modules/site-settings/site-settings.service';
import { createIsolatedTestDatabase } from './support/isolated-test-database';

it('saves articles through the byte boundary and publishes only the selected live homepage articles', async () => {
  const { db, close } = await createIsolatedTestDatabase();
  let app: NestExpressApplication<App> | undefined;
  try {
    const actor = await db.user.create({ data: { phone: '+989000000001' } });
    const cover = await db.media.create({
      data: { storageKey: 'fixture/gift-intro.webp', mimeType: 'image/webp', sizeBytes: 100 },
    });
    const config = new ConfigService({
      MEDIA_STORAGE_ROOT: '/tmp/hamidian-e2e-static-media',
      MEDIA_PUBLIC_BASE_URL: 'https://media.example.test',
      CORS_ORIGINS: 'http://localhost:3002',
    });
    const mediaUrls = new PublicMediaUrlService(config);
    const catalog = new CatalogService(db, mediaUrls);
    const giftFinder = new GiftFinderSettingsService(db, mediaUrls, catalog);
    const guide = new GuideService(db, mediaUrls);
    const module = await Test.createTestingModule({
      controllers: [SiteSettingsController, GuideController],
      providers: [
        { provide: ConfigService, useValue: config },
        { provide: GuideService, useValue: guide },
        {
          provide: HomepageService,
          useValue: new HomepageService(db, catalog, mediaUrls, giftFinder, guide),
        },
        { provide: SiteSettingsService, useValue: {} },
        { provide: ContentPagesService, useValue: {} },
        { provide: CatalogMediaService, useValue: {} },
        { provide: PublicMediaUrlService, useValue: mediaUrls },
        { provide: GiftFinderSettingsService, useValue: giftFinder },
      ],
    }).compile();
    app = module.createNestApplication<NestExpressApplication<App>>();
    configureApp(app);
    app.use((req: Request & RequestWithAuth, _res: Response, next: NextFunction) => {
      if (req.header('x-test-role') === 'writer') {
        req.auth = {
          userId: actor.id,
          phone: actor.phone,
          sessionId: actor.id,
          roleCodes: [],
          permissionCodes: [
            PERMISSION_CODES.SETTINGS_READ,
            PERMISSION_CODES.SETTINGS_WRITE,
            PERMISSION_CODES.CMS_WRITE,
          ],
        };
      }
      next();
    });
    app.useGlobalGuards(new PermissionsGuard(app.get(Reflector)));
    await app.init();

    const api = request(app.getHttpServer());
    const homepagePath = '/api/v1/site-settings/homepage';
    const publicHomepagePath = '/api/v1/site-settings/public/homepage';
    const homepage = {
      primaryHeroSlides: [],
      categoryIds: [],
      popularProductIds: [],
      featuredBrandIds: [],
      manufacturerCountriesEnabled: false,
      manufacturerCountryIds: [],
    };
    // Exercise the real article handlers and exact UTF-8 byte limit.
    const articlesPath = '/api/v1/guide/articles';
    const limit = 512_000;
    const draft = { title: 'مقالهٔ مرزی فارسی', slug: 'homepage-limit-draft' };
    const exactBody = (fields: object, bytes: number) => {
      const blocks = Array.from({ length: 6 }, (_, sortOrder) => ({
        type: 'RICH_TEXT',
        sortOrder,
        content: { paragraphs: ['نقره'] },
      }));
      let remaining = bytes - Buffer.byteLength(JSON.stringify({ ...fields, blocks }));
      for (const block of blocks) {
        const length = Math.min(remaining, 90_000);
        block.content.paragraphs[0] += 'x'.repeat(length);
        remaining -= length;
      }
      return JSON.stringify({ ...fields, blocks });
    };
    const created = await api
      .post(articlesPath)
      .set('x-test-role', 'writer')
      .type('json')
      .send(exactBody(draft, limit - 1))
      .expect(201);
    await api
      .post(articlesPath)
      .set('x-test-role', 'writer')
      .type('json')
      .send(exactBody({ ...draft, slug: 'homepage-limit-exact' }, limit))
      .expect(201);
    const tooLarge = await api
      .post(articlesPath)
      .set('x-test-role', 'writer')
      .type('json')
      .send(exactBody({ ...draft, slug: 'homepage-limit-over' }, limit + 1))
      .expect(413);
    expect(tooLarge.body.error).toEqual({
      code: 'PAYLOAD_TOO_LARGE',
      message: 'حجم درخواست ذخیرهٔ مقاله نباید از ۵۰۰ کیلوبایت بیشتر باشد.',
    });
    const savedArticle = await api
      .patch(`${articlesPath}/${created.body.id}`)
      .set('x-test-role', 'writer')
      .type('json')
      .send(exactBody({ title: 'مقالهٔ ویرایش‌شده', expectedVersion: 1 }, limit))
      .expect(200);
    expect(savedArticle.body.title).toBe('مقالهٔ ویرایش‌شده');
    await api
      .patch(`${articlesPath}/${created.body.id}`)
      .set('x-test-role', 'writer')
      .type('json')
      .send(exactBody({ expectedVersion: 2 }, limit + 1))
      .expect(413);
    expect(await db.guideArticle.count({ where: { slug: 'homepage-limit-over' } })).toBe(0);
    const statusPayload = JSON.stringify({ status: 'DRAFT', expectedVersion: 2 });
    const unrelatedLimit = await api
      .patch(`${articlesPath}/${created.body.id}/status`)
      .set('x-test-role', 'writer')
      .type('json')
      .send(statusPayload.padEnd(102_401))
      .expect((result) => {
        expect(result.status).toBeGreaterThanOrEqual(400);
      });
    expect(unrelatedLimit.body.error.message).not.toContain('۵۰۰ کیلوبایت');
    expect(
      (await db.guideArticle.findUniqueOrThrow({ where: { id: created.body.id } })).version,
    ).toBe(2);

    const now = Date.now();
    const [old, next, recent, newest, future] = await Promise.all(
      [-4000, -3000, -2000, -1000, 60 * 60_000].map((delta, index) =>
        db.guideArticle.create({
          data: {
            title: `دانستنی ${index}`,
            slug: `home-guide-${index}`,
            excerpt: 'خلاصه مقاله',
            status: 'PUBLISHED',
            publishedAt: new Date(now + delta),
            cardMediaId: cover.id,
            isFeatured: index === 0,
          },
        }),
      ),
    );
    expect((await api.get(publicHomepagePath).expect(200)).body.guideArticles).toEqual([]);
    const setGuide = (guideArticles: object) =>
      api
        .put(homepagePath)
        .set('x-test-role', 'writer')
        .send({ ...homepage, guideArticles });
    const publicGuideIds = async () => {
      const result = await api.get(publicHomepagePath).expect(200);
      return result.body.guideArticles.map(({ id }: { id: string }) => id);
    };
    await setGuide({ enabled: true, mode: 'LATEST', articleIds: [] }).expect(200);
    expect(await publicGuideIds()).toEqual([newest.id, recent.id, next.id]);
    await setGuide({ enabled: true, mode: 'MANUAL', articleIds: [old.id, future.id] }).expect(400);
    await setGuide({ enabled: true, mode: 'MANUAL', articleIds: [created.body.id] }).expect(400);
    await setGuide({ enabled: true, mode: 'MANUAL', articleIds: [old.id, old.id] }).expect(400);
    const manual = { enabled: true, mode: 'MANUAL', articleIds: [old.id, newest.id, recent.id] };
    await setGuide(manual).expect(200);
    expect(await publicGuideIds()).toEqual(manual.articleIds);
    const article = (await api.get(publicHomepagePath).expect(200)).body.guideArticles[0];
    expect(article).toMatchObject({
      slug: old.slug,
      excerpt: old.excerpt,
      cardMedia: { url: 'https://media.example.test/fixture/gift-intro.webp' },
    });
    await db.guideArticle.update({ where: { id: newest.id }, data: { status: 'DRAFT' } });
    await db.guideArticle.update({ where: { id: recent.id }, data: { deletedAt: new Date() } });
    expect(await publicGuideIds()).toEqual([old.id]);
    await setGuide({ ...manual, enabled: false }).expect(200);
    expect(await publicGuideIds()).toEqual([]);
  } finally {
    await app?.close();
    await close();
  }
});
