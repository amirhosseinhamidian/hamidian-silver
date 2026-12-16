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
import { PromotionsService } from '../src/modules/promotions/promotions.service';
import { createIsolatedTestDatabase } from './support/isolated-test-database';

it('saves an unscoped draft, restores the sales scope and guards pricing after edits', async () => {
  const { db, close } = await createIsolatedTestDatabase();
  const config = new ConfigService({ CAMPAIGN_V2_CHECKOUT_ENABLED: true });
  const campaigns = new CampaignsService(db, new PublicMediaUrlService(config), undefined, config);
  const promotions = new PromotionsService(db, config);
  const module = await Test.createTestingModule({
    controllers: [CampaignsController],
    providers: [
      { provide: CampaignsService, useValue: campaigns },
      { provide: APP_GUARD, useClass: PermissionsGuard },
    ],
  }).compile();
  const app = module.createNestApplication();
  try {
    const owner = await db.user.create({ data: { phone: '+982100002222' } });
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
    const products = Array.from({ length: 60 }, (_, i) => ({
      id: randomUUID(),
      slug: `sales-wizard-ring-${i}`,
      name: `انگشتر آزمایشی ${i}`,
      status: 'ACTIVE' as const,
      salePriceToman: 500_000,
      campaignBasePriceToman: 500_000,
    }));
    await db.product.createMany({ data: products });
    const [first, second] = products;
    await db.productVariant.createMany({
      data: products.map(({ id }, index) => ({
        productId: id,
        sku: index === 0 ? 'MCR-T22-RING' : `MCR-T22-RING-${index}`,
        name: 'سایز ۵۲',
      })),
    });
    const category = await db.category.create({ data: { slug: 'wizard-rings', name: 'انگشترها' } });
    await db.productCategory.create({ data: { productId: first.id, categoryId: category.id } });
    const now = Date.now();
    const draft = {
      name: 'پیشنهاد ویزارد فروش',
      goal: 'آزمون انتخاب محصول',
      message: 'آزمون',
      budgetToman: 100_000,
      allProducts: false,
      productSlugs: [],
      categorySlugs: [],
      startsTehran: formatTehranDate(new Date(now - 3_600_000)),
      endsTehran: formatTehranDate(new Date(now + 3_600_000)),
      bannerEnabled: false,
      bannerPriority: 0,
    };
    const creation = {
      ...draft,
      slug: 'sales-wizard-draft',
      managementPurpose: 'SALES',
      activityVersion: 2,
      salesScopeMode: null,
    };
    await http.post(root).send(creation).expect(403);
    await http
      .post(root)
      .set('authorization', 'editor')
      .send({ ...creation, salesScopeMode: 'FIXED' })
      .expect(400);
    await http
      .post(root)
      .set('authorization', 'editor')
      .send({ ...creation, activityVersion: undefined })
      .expect(400);
    const { body: created } = await http
      .post(root)
      .set('authorization', 'editor')
      .send(creation)
      .expect(201);
    const id = created.id as string;
    const path = `${root}/${id}`;
    const read = () =>
      http
        .get(path)
        .expect(200)
        .then(({ body }) => body);
    const gate = () =>
      http
        .get(`${path}/publication-gate`)
        .query({ action: 'APPROVE' })
        .expect(200)
        .then(({ body }) => body);
    expect(await read()).toMatchObject({
      status: 'DRAFT',
      salesScopeMode: null,
      allProducts: false,
      productSlugs: [],
      categorySlugs: [],
    });
    expect(await gate()).toMatchObject({
      ready: false,
      blockers: ['Configure an explicit scope for the version 2 sales offer.'],
    });
    const rule = {
      kind: 'PERCENT' as const,
      value: 1000,
      minSubtotalToman: 0,
      maxDiscountToman: 75_000,
      maxDiscountBps: 5000,
      priority: 1,
      bundleProductSlugs: [],
      expectedVersion: 0,
      v2Policy: { scopeMode: 'FIXED' as const },
    };
    await expect(promotions.save(id, rule, owner.id)).rejects.toThrow('explicit scope');

    const selected = products.map(({ slug }) => slug);
    const update = (patch: Record<string, unknown>, expectedRevision: number) =>
      http
        .patch(path)
        .set('authorization', 'editor')
        .send({ ...draft, ...patch, expectedRevision });
    await http
      .patch(path)
      .send({ ...draft, productSlugs: selected, salesScopeMode: 'FIXED', expectedRevision: 1 })
      .expect(403);
    await update({ allProducts: true, productSlugs: selected, salesScopeMode: 'FIXED' }, 1).expect(
      400,
    );
    await update(
      { productSlugs: selected, categorySlugs: [category.slug], salesScopeMode: 'FIXED' },
      1,
    ).expect(400);
    await update({ productSlugs: selected, salesScopeMode: 'UNKNOWN' }, 1).expect(400);
    await update({ productSlugs: Array(251).fill(first.slug), salesScopeMode: 'FIXED' }, 1).expect(
      400,
    );
    await update({ productSlugs: selected, salesScopeMode: 'FIXED' }, 1).expect(200);
    await update({ allProducts: true, salesScopeMode: 'DYNAMIC' }, 1).expect(409);
    expect(await read()).toMatchObject({
      allProducts: false,
      salesScopeMode: 'FIXED',
      productSlugs: [...selected].sort(),
    });
    const { body: hydrated } = await http
      .post(`${root}/product-options`)
      .send({ campaignId: id, selected })
      .expect(200);
    expect(hydrated.items).toHaveLength(60);
    expect(hydrated.items).toContainEqual(
      expect.objectContaining({
        slug: first.slug,
        variantCount: 1,
        variantPreview: [{ sku: 'MCR-T22-RING', name: 'سایز ۵۲' }],
      }),
    );
    await http
      .post(`${root}/product-options`)
      .send({ campaignId: id, selected: Array(251).fill(first.slug) })
      .expect(400);

    await expect(
      promotions.save(id, { ...rule, v2Policy: { scopeMode: 'DYNAMIC' } }, owner.id),
    ).rejects.toThrow('scope mode saved');
    await promotions.save(id, rule, owner.id);
    expect(await gate()).toMatchObject({ ready: true });
    const revision = (await read()).revision as number;
    await update({ productSlugs: [second.slug], salesScopeMode: 'FIXED' }, revision).expect(200);
    expect(await gate()).toMatchObject({
      ready: false,
      blockers: ['Save the promotion again to apply the updated sales scope.'],
    });
    await promotions.save(id, { ...rule, expectedVersion: 1 }, owner.id);
    expect(await promotions.v2Readiness(id)).toMatchObject({ ready: true, productsChecked: 1 });
    const persistedRule = await db.campaignPromotion.findUniqueOrThrow({
      where: { campaignId: id },
    });
    expect(persistedRule.v2PricingPolicy).toMatchObject({ fixedProductIds: [second.id] });
    const secondRevision = (await read()).revision as number;
    await update(
      { categorySlugs: [category.slug], salesScopeMode: 'DYNAMIC' },
      secondRevision,
    ).expect(200);
    await promotions.save(
      id,
      { ...rule, expectedVersion: 2, v2Policy: { scopeMode: 'DYNAMIC' } },
      owner.id,
    );
    expect(await promotions.v2Readiness(id)).toMatchObject({ ready: true, productsChecked: 1 });
    expect(await read()).toMatchObject({
      salesScopeMode: 'DYNAMIC',
      allProducts: false,
      categorySlugs: [category.slug],
      productSlugs: [],
    });
    await update(
      { allProducts: true, salesScopeMode: 'DYNAMIC' },
      (await read()).revision as number,
    ).expect(200);
    expect(await read()).toMatchObject({
      salesScopeMode: 'DYNAMIC',
      allProducts: true,
      categorySlugs: [],
      productSlugs: [],
    });

    const { body: unused } = await http
      .post(root)
      .set('authorization', 'editor')
      .send({ ...creation, slug: 'unused-sales-wizard' })
      .expect(201);
    await http
      .delete(`${root}/${unused.id}`)
      .set('authorization', 'editor')
      .send({ expectedRevision: 1, requestId: randomUUID(), reason: 'آزمون کنارگذاری' })
      .expect(200);
  } finally {
    await app.close();
    await close();
  }
}, 90_000);
