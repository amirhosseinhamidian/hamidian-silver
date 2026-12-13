import { ValidationPipe, type INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import type { NextFunction, Request, Response } from 'express';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import type { App } from 'supertest/types';
import { configureApiRouting } from '../src/app.setup';
import { HttpExceptionFilter } from '../src/common/http-exception.filter';
import type { RequestWithAuth } from '../src/modules/authorization/authorization.types';
import { PermissionsGuard } from '../src/modules/authorization/permissions.guard';
import { PERMISSION_CODES } from '../src/modules/authorization/rbac.constants';
import { CatalogAttributesService } from '../src/modules/catalog/catalog-attributes.service';
import { CatalogService } from '../src/modules/catalog/catalog.service';
import { ProductComplementsController } from '../src/modules/catalog/product-complements.controller';
import { ProductComplementRulesService } from '../src/modules/catalog/product-complement-rules.service';
import { PublicMediaUrlService } from '../src/modules/catalog/public-media-url.service';
import { createIsolatedTestDatabase } from './support/isolated-test-database';

it('keeps related pairs while filtering, ordering and validating directional complements', async () => {
  const { db, close } = await createIsolatedTestDatabase();
  let app: INestApplication<App> | undefined;
  try {
    const actor = await db.user.create({ data: { phone: '+989000000023' } });
    const [pendants, chains, silver, unlisted] = await Promise.all(
      ['pendants', 'chains', 'silver', 'unlisted'].map((name) =>
        db.category.create({ data: { name, slug: `pf23-${name}` } }),
      ),
    );
    const [defaultWarehouse, branch] = await Promise.all([
      db.warehouse.create({ data: { name: 'Checkout', code: 'PF23-MAIN', isDefault: true } }),
      db.warehouse.create({ data: { name: 'Branch', code: 'PF23-BRANCH' } }),
    ]);
    const product = (slug: string, categoryId: string, stock = 1, checkout = true) =>
      db.product.create({
        data: {
          slug,
          name: slug,
          status: 'ACTIVE',
          kind: 'JEWELRY',
          salePriceToman: 10_000,
          categories: { create: { categoryId } },
          variants: {
            create: {
              sku: `PF23-${slug}`,
              inventories: {
                create: { onHand: stock, warehouseId: checkout ? defaultWarehouse.id : branch.id },
              },
            },
          },
        },
      });
    const [pendant, manual, chain, tooWide, unknown, otherWarehouse, outOfStock] =
      await Promise.all([
        product('pf23-pendant', pendants.id),
        product('pf23-manual', silver.id),
        product('pf23-chain', chains.id),
        product('pf23-wide', chains.id),
        product('pf23-unknown', chains.id),
        product('pf23-branch', chains.id, 4, false),
        product('pf23-empty', chains.id, 0),
      ]);
    const attributes = new CatalogAttributesService(db);
    const definition = (code: string, categoryId: string, kind: 'BOOLEAN' | 'NUMBER') =>
      attributes.createDefinition({
        code,
        label: code,
        kind,
        unit: kind === 'NUMBER' ? 'MILLIMETER' : 'NONE',
        sortOrder: 1,
        source: 'MANUAL',
        isActive: true,
        isRequired: false,
        categoryIds: [categoryId],
        excludedCategoryIds: [],
        options: [],
        legacyMappings: [],
      });
    const [included, opening, width] = await Promise.all([
      definition('pf23-included', pendants.id, 'BOOLEAN'),
      definition('pf23-opening', pendants.id, 'NUMBER'),
      definition('pf23-width', chains.id, 'NUMBER'),
    ]);
    const number = (number: number) => ({ number, unit: 'MILLIMETER' });
    await db.catalogProductAttributeValue.createMany({
      data: [
        {
          productId: pendant.id,
          attributeCode: included.code,
          definitionVersion: 1,
          revision: 1,
          value: { boolean: false },
        },
        {
          productId: pendant.id,
          attributeCode: opening.code,
          definitionVersion: 1,
          revision: 1,
          value: number(3),
        },
        ...[chain, tooWide, otherWarehouse, outOfStock].map((item) => ({
          productId: item.id,
          attributeCode: width.code,
          definitionVersion: 1,
          revision: 1,
          value: number(item.id === tooWide.id ? 4 : 2),
        })),
      ],
    });

    const catalog = new CatalogService(
      db,
      new PublicMediaUrlService(
        new ConfigService({
          MEDIA_PUBLIC_BASE_URL: 'https://media.example.test/media',
        }),
      ),
      attributes,
    );
    const module = await Test.createTestingModule({
      controllers: [ProductComplementsController],
      providers: [
        { provide: CatalogService, useValue: catalog },
        { provide: ProductComplementRulesService, useValue: new ProductComplementRulesService(db) },
      ],
    }).compile();
    app = module.createNestApplication<INestApplication<App>>();
    configureApiRouting(app);
    app.use((req: Request & RequestWithAuth, _res: Response, next: NextFunction) => {
      const role = req.header('x-test-role');
      if (role !== 'anonymous')
        req.auth = {
          userId: actor.id,
          phone: actor.phone,
          sessionId: actor.id,
          roleCodes: [],
          permissionCodes:
            role === 'reader'
              ? [PERMISSION_CODES.CATALOG_READ]
              : [PERMISSION_CODES.CATALOG_READ, PERMISSION_CODES.CATALOG_WRITE],
        };
      next();
    });
    app.useGlobalGuards(new PermissionsGuard(new Reflector()));
    app.useGlobalPipes(
      new ValidationPipe({
        transform: true,
        whitelist: true,
        forbidNonWhitelisted: true,
        transformOptions: { enableImplicitConversion: true },
      }),
    );
    app.useGlobalFilters(new HttpExceptionFilter());
    await app.init();

    const http = request(app.getHttpServer());
    const route = '/api/v1/catalog';
    const rulePath = route + '/complement-rules/' + randomUUID();
    const rule = {
      sourceCategoryId: pendants.id,
      targetCategoryId: chains.id,
      priority: 1,
      isActive: true,
      sourceAbsentAttributeCode: included.code,
      sourceOpeningAttributeCode: opening.code,
      targetWidthAttributeCode: width.code,
      requireKnownFit: true,
    };
    await http.put(rulePath).set('x-test-role', 'reader').send(rule).expect(403);
    await http.put(rulePath).set('x-test-role', 'anonymous').send(rule).expect(401);
    await http
      .put(rulePath)
      .send({ ...rule, isActive: 'false' })
      .expect(400);
    await http
      .put(rulePath)
      .send({ ...rule, sourceOpeningAttributeCode: included.code })
      .expect(400);
    await http.put(rulePath).send(rule).expect(200);
    const fallbackPath = route + '/complement-rules/' + randomUUID();
    const fallback = {
      sourceCategoryId: pendants.id,
      targetCategoryId: chains.id,
      priority: 20,
      isActive: true,
      requireKnownFit: false,
    };
    await http
      .put(fallbackPath)
      .send({
        ...fallback,
      })
      .expect(200);

    await catalog.updateProductRelations(pendant.id, [chain.id]);
    await catalog.updateProduct(pendant.id, {
      complementProductIds: [manual.id, chain.id, tooWide.id],
    });
    await expect(
      catalog.updateProduct(pendant.id, { complementProductIds: [pendant.id] }),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      catalog.updateProduct(pendant.id, {
        complementProductIds: [chain.id, chain.id.toUpperCase()],
      }),
    ).rejects.toMatchObject({ status: 400 });
    const relations = await catalog.listProductRelations(pendant.id);
    expect(relations.map(({ id }) => id)).toEqual([chain.id]);
    await catalog.updateProductRelations(pendant.id, []);
    expect(await catalog.listProductRelations(pendant.id)).toEqual([]);
    expect(
      (await http.get(`${route}/products/${pendant.id}/complements`).expect(200)).body.map(
        ({ id }: { id: string }) => id,
      ),
    ).toEqual([manual.id, chain.id, tooWide.id]);
    expect((await http.get(`${route}/products/${chain.id}/complements`).expect(200)).body).toEqual(
      [],
    );

    const read = async (sources: string[], excluded: string[] = []) => {
      const result = await http
        .post(route + '/public/complements')
        .set('x-test-role', 'anonymous')
        .send({ sources, excluded })
        .expect(200)
        .expect('Cache-Control', 'no-store')
        .expect('X-Robots-Tag', 'noindex');
      return result.body.map(
        ({ product, sourceSlug }: { product: { slug: string }; sourceSlug: string }) => [
          product.slug,
          sourceSlug,
        ],
      );
    };
    expect(await read([pendant.slug])).toEqual([
      [manual.slug, pendant.slug],
      [chain.slug, pendant.slug],
    ]);
    expect(await read([pendant.slug, chain.slug], [manual.slug])).toEqual([]);
    expect(await read([chain.slug])).toEqual([]);

    await catalog.updateProduct(pendant.id, { complementProductIds: [manual.id] });
    expect(await read([pendant.slug], [manual.slug])).toEqual([[chain.slug, pendant.slug]]);
    await http
      .put(rulePath)
      .send({ ...rule, requireKnownFit: false })
      .expect(200);
    expect(await read([pendant.slug], [manual.slug])).toEqual(
      [
        [chain.slug, pendant.slug],
        [unknown.slug, pendant.slug],
      ].sort(([left], [right]) => {
        const leftId = left === chain.slug ? chain.id : unknown.id;
        const rightId = right === chain.slug ? chain.id : unknown.id;
        return leftId.localeCompare(rightId);
      }),
    );
    await db.catalogProductAttributeValue.create({
      data: {
        productId: pendant.id,
        attributeCode: included.code,
        definitionVersion: 1,
        revision: 2,
        value: { boolean: true },
      },
    });
    expect(await read([pendant.slug], [manual.slug])).toEqual([]);
    await http
      .put(fallbackPath)
      .send({ ...fallback, isActive: false })
      .expect(200);
    await catalog.updateProduct(chain.id, { complementProductIds: [pendant.id] });
    expect(await read([chain.slug])).toEqual([[pendant.slug, chain.slug]]);
    await catalog.updateProduct(chain.id, { complementProductIds: [] });
    expect(await read([chain.slug])).toEqual([]);
    await http
      .put(rulePath)
      .send({ ...rule, targetCategoryId: unlisted.id })
      .expect(400);
  } finally {
    await app?.close();
    await close();
  }
}, 60_000);
