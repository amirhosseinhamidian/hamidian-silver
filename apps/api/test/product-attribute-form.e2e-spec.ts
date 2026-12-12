import { BadRequestException, ConflictException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomInt, randomUUID } from 'node:crypto';
import {
  CatalogAttributeKind,
  CatalogAttributeSource,
  CatalogAttributeUnit,
  ProductKind,
  ProductStatus,
  SizeMode,
} from '../src/generated/prisma/enums';
import { PrismaService } from '../src/infrastructure/database/prisma.service';
import { CatalogAttributesService } from '../src/modules/catalog/catalog-attributes.service';
import { CatalogService } from '../src/modules/catalog/catalog.service';
import type { PublicMediaUrlService } from '../src/modules/catalog/public-media-url.service';

it('writes the form and versioned values atomically, sharing the valid value across PDP and Facet', async () => {
  const prisma = new PrismaService(new ConfigService());
  const registry = new CatalogAttributesService(prisma);
  const catalog = new CatalogService(prisma, {} as PublicMediaUrlService, registry);
  const suffix = randomUUID();
  const code = `pf-fineness-${suffix}`;
  const collisionCode = `pf-collision-${suffix}`;
  const slug = `pf03-${suffix}`;
  const phone = `+9890${String(randomInt(100_000_000)).padStart(8, '0')}`;
  const idempotencyKey = randomUUID();
  const text = { key: 'عيار نقره', value: 'متن قدیمی ۹۲۵', sortOrder: 1 };
  const typed = (number: number, version = 1, revision = 0) => ({
    code,
    definitionVersion: version,
    expectedRevision: revision,
    value: { number, unit: CatalogAttributeUnit.PER_MILLE },
  });
  try {
    const root = await prisma.category.create({ data: { name: 'Root', slug: `root-${slug}` } });
    const child = await prisma.category.create({
      data: { name: 'Inherited', slug: `child-${slug}`, parentId: root.id },
    });
    const excluded = await prisma.category.create({
      data: { name: 'Excluded', slug: `excluded-${slug}`, parentId: root.id },
    });
    const warehouse = await prisma.warehouse.create({
      data: { code: slug, name: 'Fixture warehouse' },
    });
    const actor = await prisma.user.create({ data: { phone } });
    const config = {
      label: 'عیار ساختاریافته',
      kind: CatalogAttributeKind.NUMBER,
      source: CatalogAttributeSource.MANUAL,
      unit: CatalogAttributeUnit.PER_MILLE,
      isActive: true,
      sortOrder: 1,
      categoryIds: [root.id],
      excludedCategoryIds: [excluded.id],
      options: [],
      legacyMappings: [],
      showInProductForm: false,
      showOnProductPage: true,
      legacyTextKeys: ['عیار نقره'],
    };
    await registry.createDefinition({ code, ...config });
    const input = {
      kind: ProductKind.JEWELRY,
      name: 'PF03 fixture',
      slug,
      salePriceToman: 200_000,
      status: ProductStatus.ACTIVE,
      categoryIds: [child.id],
      sizeMode: SizeMode.NONE,
      idempotencyKey,
      variants: [{ sku: slug, initialInventory: { warehouseId: warehouse.id, quantity: 2 } }],
    };
    await expect(
      catalog.createProduct({ ...input, typedAttributes: [typed(1001)] }, actor.id, true),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      catalog.createProduct(
        { ...input, categoryIds: [excluded.id], typedAttributes: [typed(925)] },
        actor.id,
        true,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      catalog.createProduct(
        { ...input, attributes: [text], typedAttributes: [typed(925)] },
        actor.id,
        true,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(await prisma.product.findUnique({ where: { slug } })).toBeNull();

    const product = await catalog.createProduct(
      { ...input, typedAttributes: [typed(925)] },
      actor.id,
      true,
    );
    // A previous client could store the text separately. Keep it when updating the typed value.
    await catalog.updateProduct(product.id, { attributes: [text] });
    const facet = (number: number) =>
      catalog.searchPublicCatalog({
        scopeCategory: root.slug,
        attributes: [{ code, min: number, max: number }],
      });
    const publicProduct = () => catalog.getPublicProduct(slug);
    await expect(publicProduct()).resolves.toMatchObject({
      attributes: [text],
      typedAttributes: [
        {
          code,
          showOnProductPage: true,
          replacesTextKeys: [text.key],
          value: typed(925).value,
        },
      ],
    });
    expect((await facet(925)).items.map(({ id }) => id)).toEqual([product.id]);

    const { legacyTextKeys, showOnProductPage, showInProductForm, ...legacyConfig } = config;
    await registry.updateDefinition(code, { ...legacyConfig, expectedVersion: 1 });
    await expect(
      catalog.updateProduct(product.id, {
        name: 'Stale write',
        typedAttributes: [typed(950, 1, 1)],
      }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect((await catalog.getProduct(product.id)).name).toBe(input.name);
    await catalog.updateProduct(product.id, { typedAttributes: [typed(950, 2, 1)] });
    expect((await facet(950)).items.map(({ id }) => id)).toEqual([product.id]);
    expect((await facet(925)).items).toHaveLength(0);
    const updated = await publicProduct();
    expect(updated.typedAttributes?.[0]).toMatchObject({
      showOnProductPage,
      replacesTextKeys: [text.key],
      value: typed(950).value,
    });
    expect((await registry.listProductValues(product.id))[0]?.definition.showInProductForm).toBe(
      showInProductForm,
    );

    await registry.createDefinition({
      ...config,
      code: collisionCode,
      legacyTextKeys,
      showOnProductPage: false,
    });
    expect((await publicProduct()).typedAttributes?.[0]?.replacesTextKeys).toEqual([]);
    await expect(
      catalog.updateProduct(product.id, {
        categoryIds: [excluded.id],
        typedAttributes: [],
      }),
    ).rejects.toBeInstanceOf(ConflictException);
    await catalog.updateProduct(product.id, {
      categoryIds: [excluded.id],
      typedAttributes: [],
      acknowledgedOutOfScopeAttributeCodes: [code],
    });
    expect((await facet(950)).items).toHaveLength(0);
    expect((await publicProduct()).typedAttributes).toBeUndefined();
    expect((await publicProduct()).attributes).toMatchObject([text]);
    expect(await registry.listProductValues(product.id, true)).toEqual([
      expect.objectContaining({ revision: 2, definitionVersion: 2, value: typed(950).value }),
    ]);
    expect(
      await prisma.catalogProductAttributeValue.count({ where: { productId: product.id } }),
    ).toBe(2);
    await catalog.updateProduct(product.id, { categoryIds: [child.id], typedAttributes: [] });
    const competing = await Promise.allSettled(
      [951, 952].map((number) =>
        catalog.updateProduct(product.id, { typedAttributes: [typed(number, 2, 2)] }),
      ),
    );
    expect(competing.filter(({ status }) => status === 'fulfilled')).toHaveLength(1);
    expect(competing.filter(({ status }) => status === 'rejected')).toEqual([
      expect.objectContaining({ reason: expect.any(ConflictException) }),
    ]);
    expect(
      await prisma.catalogProductAttributeValue.count({ where: { productId: product.id } }),
    ).toBe(3);
  } finally {
    try {
      await prisma.catalogCreationReceipt.deleteMany({ where: { key: idempotencyKey } });
      await prisma.inventoryMovement.deleteMany({
        where: { inventory: { warehouse: { code: slug } } },
      });
      await prisma.inventory.deleteMany({ where: { warehouse: { code: slug } } });
      await prisma.product.deleteMany({ where: { slug } });
      await prisma.warehouse.deleteMany({ where: { code: slug } });
      await prisma.user.deleteMany({ where: { phone } });
      await prisma.catalogAttributeVersion.deleteMany({
        where: { attributeCode: { in: [code, collisionCode] } },
      });
      await prisma.catalogAttributeDefinition.deleteMany({
        where: { code: { in: [code, collisionCode] } },
      });
      await prisma.category.deleteMany({
        where: { slug: { in: [`root-${slug}`, `child-${slug}`, `excluded-${slug}`] } },
      });
    } finally {
      await prisma.$disconnect();
    }
  }
}, 25000);
