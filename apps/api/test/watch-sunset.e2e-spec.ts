import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../src/infrastructure/database/prisma.service';
import { CatalogService } from '../src/modules/catalog/catalog.service';
import type { PublicMediaUrlService } from '../src/modules/catalog/public-media-url.service';
import { BsjSilverCrawlerAdapter } from '../src/modules/supplier-imports/adapters/bsj-silver-crawler.adapter';
import { SaatYekCrawlerAdapter } from '../src/modules/supplier-imports/adapters/saatyek-crawler.adapter';
import { SupplierImportsService } from '../src/modules/supplier-imports/supplier-imports.service';

it('blocks retired catalog inputs and preserves supplier history and an eligible BSJ import', async () => {
  const db = new PrismaService(new ConfigService());
  const catalog = new CatalogService(db, {} as PublicMediaUrlService);
  const imports = new SupplierImportsService(
    db,
    new BsjSilverCrawlerAdapter(),
    new SaatYekCrawlerAdapter(),
  );
  const key = randomUUID();
  const supplierIds: string[] = [];
  const draftIds: string[] = [];
  const sourceIds: string[] = [];
  const runIds: string[] = [];
  const userIds: string[] = [];
  async function createDraft(hostname: string, adapterKey: string, isActive: boolean) {
    const supplier = await db.supplier.create({
      data: { code: `${key}-${supplierIds.length}`, name: hostname },
    });
    supplierIds.push(supplier.id);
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
    sourceIds.push(source.id);
    const run = await db.supplierCrawlRun.create({
      data: {
        supplierSourceId: source.id,
        targetUrl: source.baseUrl,
        status: 'FAILED',
        scope: 'CATALOG',
      },
    });
    runIds.push(run.id);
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
    draftIds.push(draft.id);
    return { draft, run, source };
  }

  try {
    const bsj = await createDraft('bsjsilver.com', 'bsj-silver', true);
    const retired = await createDraft('saatyek.com', 'saatyek-watch', false);
    const actor = await db.user.create({ data: { phone: `+0${BigInt(`0x${key.slice(0, 8)}`)}` } });
    userIds.push(actor.id);
    const pendant = {
      slug: key,
      name: 'آویز نقره طرح ساعت',
      sizeMode: 'NONE',
      status: 'ACTIVE',
      salePriceToman: 85_000,
      variants: [{ sku: key }],
    } as const;
    const input = { ...pendant, variants: [...pendant.variants] };

    await expect(
      catalog.createProduct(
        { ...input, kind: 'WATCH', supplierImportDraftId: bsj.draft.id },
        actor.id,
      ),
    ).rejects.toThrow('ساعت در کاتالوگ');
    expect(await db.supplierProductImportDraft.findUnique({ where: { id: bsj.draft.id } })).toEqual(
      bsj.draft,
    );
    await expect(
      catalog.createProduct(
        { ...input, kind: 'JEWELRY', supplierImportDraftId: retired.draft.id },
        actor.id,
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
    );
    await expect(catalog.getPublicProduct(key)).resolves.toMatchObject({ id: created.id });
    await catalog.updateProductStatus(created.id, 'ARCHIVED');
    await expect(catalog.getPublicProduct(key)).rejects.toThrow('not found');
    await expect(catalog.updateProductStatus(created.id, 'ACTIVE')).resolves.toMatchObject({
      kind: 'JEWELRY',
      status: 'ACTIVE',
    });
  } finally {
    await db.supplierProductImportDraft.deleteMany({ where: { id: { in: draftIds } } });
    await db.supplierCrawlRun.deleteMany({ where: { id: { in: runIds } } });
    await db.supplierSource.deleteMany({ where: { id: { in: sourceIds } } });
    await db.supplier.deleteMany({ where: { id: { in: supplierIds } } });
    await db.product.deleteMany({ where: { slug: { in: [key, `${key}-legacy`] } } });
    await db.user.deleteMany({ where: { id: { in: userIds } } });
    await db.$disconnect();
  }
});
