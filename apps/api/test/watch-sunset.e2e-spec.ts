import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import { CatalogService } from '../src/modules/catalog/catalog.service';
import { PublicMediaUrlService } from '../src/modules/catalog/public-media-url.service';
import { BsjSilverCrawlerAdapter } from '../src/modules/supplier-imports/adapters/bsj-silver-crawler.adapter';
import { SupplierImportsService } from '../src/modules/supplier-imports/supplier-imports.service';
import { createIsolatedTestDatabase } from './support/isolated-test-database';

it('blocks retired catalog inputs and preserves supplier history and an eligible BSJ import', async () => {
  const { db, close } = await createIsolatedTestDatabase();
  const mediaUrls = new PublicMediaUrlService(
    new ConfigService({ MEDIA_PUBLIC_BASE_URL: 'https://media.example.test/media' }),
  );
  const catalog = new CatalogService(db, mediaUrls);
  const imports = new SupplierImportsService(db, new BsjSilverCrawlerAdapter());
  const key = randomUUID();
  async function createDraft(hostname: string, adapterKey: string, isActive: boolean) {
    const supplier = await db.supplier.create({
      data: { code: `${key}-${isActive ? 'active' : 'retired'}`, name: hostname },
    });
    const source = await db.supplierSource.create({
      data: {
        supplierId: supplier.id,
        hostname,
        name: hostname,
        baseUrl: `https://${hostname}/`,
        adapterKey,
        crawlerType: 'CUSTOM_ADAPTER',
        isActive,
        deletedAt: isActive ? null : new Date(),
      },
    });
    const run = await db.supplierCrawlRun.create({
      data: {
        supplierSourceId: source.id,
        targetUrl: source.baseUrl,
        status: 'FAILED',
        scope: 'CATALOG',
      },
    });
    const draft = await db.supplierProductImportDraft.create({
      data: {
        supplierSourceId: source.id,
        crawlRunId: run.id,
        title: 'عنوان پیش‌نویس',
        sourceUrl: `${source.baseUrl}product/${key}`,
        sourceProductKey: key,
        attributes: [],
        imageUrls: [],
        rawPayload: {},
        lastCrawledAt: new Date(),
      },
    });
    return { draft, run, source };
  }

  try {
    const bsj = await createDraft('bsjsilver.com', 'bsj-silver', true);
    const retired = await createDraft('saatyek.com', 'saatyek-watch', false);
    const actor = await db.user.create({ data: { phone: '+989000000024' } });
    const category = await db.category.create({
      data: { name: 'Silver pendants', slug: 'fixture-silver-pendants' },
    });
    const image = await db.media.create({
      data: { storageKey: 'fixture/bsj-silver-pendant.png', mimeType: 'image/png', sizeBytes: 240 },
    });
    const warehouse = await db.warehouse.create({
      data: { name: 'Fixture warehouse', code: 'WATCH-SUNSET-TEST' },
    });
    const pendant = {
      slug: key,
      name: 'آویز نقره طرح ساعت',
      sizeMode: 'NONE',
      status: 'ACTIVE',
      salePriceToman: 85_000,
      categoryIds: [category.id],
      media: [{ mediaId: image.id }],
      idempotencyKey: randomUUID(),
      variants: [{ sku: key, initialInventory: { warehouseId: warehouse.id, quantity: 1 } }],
    } as const;
    const input = { ...pendant, variants: [...pendant.variants] };

    await expect(
      catalog.createProduct(
        { ...input, kind: 'WATCH', supplierImportDraftId: bsj.draft.id },
        actor.id,
        true,
      ),
    ).rejects.toThrow('ساعت در کاتالوگ');
    expect(await db.supplierProductImportDraft.findUnique({ where: { id: bsj.draft.id } })).toEqual(
      bsj.draft,
    );
    await expect(
      catalog.createProduct(
        { ...input, kind: 'JEWELRY', supplierImportDraftId: retired.draft.id },
        actor.id,
        true,
      ),
    ).rejects.toThrow('منبع ساعت یک');
    await expect(imports.retryRun(retired.run.id)).rejects.toThrow();
    const scopedDrafts = { page: 1, pageSize: 10, supplierSourceId: retired.source.id };
    await expect(imports.listDrafts(scopedDrafts)).resolves.toMatchObject({ total: 0, items: [] });
    await expect(imports.listDrafts({ ...scopedDrafts, view: 'HISTORY' })).resolves.toMatchObject({
      total: 1,
      items: [{ id: retired.draft.id, status: retired.draft.status }],
    });
    const legacy = await db.product.create({
      data: { slug: `${key}-legacy`, name: 'Existing product', status: 'ACTIVE' },
    });
    await expect(catalog.getPublicProduct(legacy.slug)).resolves.toMatchObject({ id: legacy.id });
    await catalog.updateProductStatus(legacy.id, 'ARCHIVED');
    await expect(catalog.updateProductStatus(legacy.id, 'ACTIVE')).rejects.toThrow('نوع کالا');
    const created = await catalog.createProduct(
      { ...input, kind: 'JEWELRY', supplierImportDraftId: bsj.draft.id },
      actor.id,
      true,
    );
    await expect(catalog.getPublicProduct(key)).resolves.toMatchObject({ id: created.id });
    await catalog.updateProductStatus(created.id, 'ARCHIVED');
    await expect(catalog.getPublicProduct(key)).rejects.toThrow('not found');
    await expect(catalog.updateProductStatus(created.id, 'ACTIVE')).resolves.toMatchObject({
      kind: 'JEWELRY',
      status: 'ACTIVE',
    });
  } finally {
    await close();
  }
});
