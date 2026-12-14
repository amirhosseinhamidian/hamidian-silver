import { ValidationPipe, type INestApplication } from '@nestjs/common';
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
import { ProductFormTemplatesController } from '../src/modules/catalog/product-form-templates.controller';
import { ProductFormTemplatesService } from '../src/modules/catalog/product-form-templates.service';
import { createIsolatedTestDatabase } from './support/isolated-test-database';

it('validates template scope, permissions and revisions and keeps one active default per scope', async () => {
  const { db, close } = await createIsolatedTestDatabase();
  let app: INestApplication<App> | undefined;
  try {
    const root = await db.category.create({ data: { name: 'Bracelets', slug: 'pf15-bracelets' } });
    const child = await db.category.create({
      data: { name: 'Silver bracelets', slug: 'pf15-child', parentId: root.id },
    });
    const excluded = await db.category.create({
      data: { name: 'Excluded', slug: 'pf15-excluded', parentId: root.id },
    });
    const size = await db.sizeGroup.create({
      data: { code: 'PF15', name: 'Bracelet sizes', selectionLabel: 'Size', cartLabel: 'Size' },
    });
    const inactiveSize = await db.sizeGroup.create({
      data: {
        code: 'PF15-OLD',
        name: 'Old sizes',
        selectionLabel: 'Size',
        cartLabel: 'Size',
        isActive: false,
      },
    });
    const actor = await db.user.create({ data: { phone: '+989000000029' } });
    const registry = new CatalogAttributesService(db);
    const style = await registry.createDefinition({
      code: 'pf15-style',
      label: 'Style',
      kind: 'SELECT',
      unit: 'NONE',
      source: 'MANUAL',
      sortOrder: 1,
      isActive: true,
      isRequired: true,
      options: [{ code: 'modern', label: 'Modern' }],
      categoryIds: [root.id],
      excludedCategoryIds: [excluded.id],
      legacyMappings: [],
    });
    const fineness = await registry.createDefinition({
      code: 'pf15-purity',
      label: 'Purity',
      kind: 'NUMBER',
      unit: 'PER_MILLE',
      source: 'MANUAL',
      sortOrder: 2,
      isActive: true,
      isRequired: true,
      options: [],
      categoryIds: [root.id],
      excludedCategoryIds: [],
      legacyMappings: [],
    });
    const product = await db.product.create({
      data: { name: 'Existing', slug: 'pf15-existing', defaultPlatingType: 'GOLD' },
    });
    const module = await Test.createTestingModule({
      controllers: [ProductFormTemplatesController],
      providers: [
        {
          provide: ProductFormTemplatesService,
          useValue: new ProductFormTemplatesService(db),
        },
      ],
    }).compile();
    app = module.createNestApplication<INestApplication<App>>();
    configureApiRouting(app);
    app.use((req: Request & RequestWithAuth, _res: Response, next: NextFunction) => {
      const role = req.header('x-test-role');
      if (role !== 'anonymous') {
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
      }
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

    const api = request(app.getHttpServer());
    const path = '/api/v1/catalog/product-form-templates';
    const template = {
      title: 'Bracelet template',
      categoryId: child.id,
      sizeGroupId: size.id,
      defaultPlatingType: 'RHODIUM',
      isActive: true,
      isDefault: true,
      attributes: [
        {
          code: style.code,
          definitionVersion: style.version,
          defaultValue: { optionCode: 'modern' },
        },
        { code: fineness.code, definitionVersion: fineness.version },
      ],
    };
    await api.get(path).set('x-test-role', 'anonymous').expect(401);
    await api.post(path).set('x-test-role', 'reader').send(template).expect(403);
    await api
      .post(path)
      .send({ ...template, initialInventory: 10 })
      .expect(400);
    await api
      .post(path)
      .send({ ...template, isActive: 'false' })
      .expect(400);
    await api
      .post(path)
      .send({ ...template, isActive: false })
      .expect(400);
    await api
      .post(path)
      .send({ ...template, sizeGroupId: inactiveSize.id })
      .expect(400);
    await api
      .post(path)
      .send({ ...template, categoryId: excluded.id })
      .expect(400);
    await api
      .post(path)
      .send({ ...template, categoryId: null })
      .expect(400);
    await api
      .post(path)
      .send({
        ...template,
        attributes: [{ ...template.attributes[0], definitionVersion: style.version + 1 }],
      })
      .expect(409);
    await api
      .post(path)
      .send({
        ...template,
        attributes: [{ ...template.attributes[0], defaultValue: { optionCode: 'unknown' } }],
      })
      .expect(400);
    await api
      .post(path)
      .send({
        ...template,
        attributes: [
          { ...template.attributes[1], defaultValue: { number: 925, unit: 'PER_MILLE' } },
        ],
      })
      .expect(400);

    const { body: first } = await api.post(path).send(template).expect(201);
    expect(first).toMatchObject({ ...template, revision: 1 });
    const { body: second } = await api
      .post(path)
      .send({ ...template, title: 'Later template' })
      .expect(201);
    expect(await db.productFormTemplate.findUnique({ where: { id: first.id } })).toMatchObject({
      isDefault: false,
      revision: 2,
    });
    await api
      .patch(`${path}/${first.id}`)
      .send({ ...template, expectedRevision: 1 })
      .expect(409);
    await api
      .patch(`${path}/${second.id}`)
      .set('x-test-role', 'reader')
      .send({ ...template, expectedRevision: 1 })
      .expect(403);

    const general = { ...template, title: 'General', categoryId: null, attributes: [] };
    const { body: fallback } = await api.post(path).send(general).expect(201);
    const races = await Promise.all([
      api
        .patch(`${path}/${second.id}`)
        .send({ ...template, title: 'First update', expectedRevision: 1 }),
      api
        .patch(`${path}/${second.id}`)
        .send({ ...template, title: 'Second update', expectedRevision: 1 }),
    ]);
    expect(races.map(({ status }) => status).sort()).toEqual([200, 409]);
    expect(
      await db.productFormTemplate.count({ where: { isDefault: true, categoryId: child.id } }),
    ).toBe(1);
    expect(await db.productFormTemplate.findUnique({ where: { id: fallback.id } })).toMatchObject({
      isDefault: true,
      categoryId: null,
    });
    const listed = (
      await api.get(`${path}?page=1&limit=1`).set('x-test-role', 'reader').expect(200)
    ).body;
    expect(listed).toMatchObject({ total: 3, page: 1, limit: 1 });
    expect(listed.items).toHaveLength(1);
    await api
      .patch(`${path}/${randomUUID()}`)
      .send({ ...template, expectedRevision: 1 })
      .expect(404);
    await db.category.update({ where: { id: child.id }, data: { isActive: false } });
    await api
      .patch(`${path}/${second.id}`)
      .send({ ...template, isActive: false, isDefault: false, expectedRevision: 2 })
      .expect(200);
    expect(await db.product.findUnique({ where: { id: product.id } })).toMatchObject({
      name: product.name,
      defaultPlatingType: 'GOLD',
      updatedAt: product.updatedAt,
    });
  } finally {
    await app?.close();
    await close();
  }
}, 60_000);
