import { ConfigService } from '@nestjs/config';
import type { PrismaService } from '../src/infrastructure/database/prisma.service';
import { CatalogService } from '../src/modules/catalog/catalog.service';
import { PublicMediaUrlService } from '../src/modules/catalog/public-media-url.service';
import { PricingService } from '../src/modules/pricing/pricing.service';
import { BsjSilverCrawlerAdapter } from '../src/modules/supplier-imports/adapters/bsj-silver-crawler.adapter';
import { SupplierImportsService } from '../src/modules/supplier-imports/supplier-imports.service';
import { createIsolatedTestDatabase } from './support/isolated-test-database';

describe('product-level supplier sourcing', () => {
  let db: PrismaService;
  let close: () => Promise<void>;
  let pricing: PricingService;
  let catalog: CatalogService;

  beforeAll(async () => {
    ({ db, close } = await createIsolatedTestDatabase());
    pricing = new PricingService(db);
    catalog = new CatalogService(db, new PublicMediaUrlService(new ConfigService()));
  });

  afterAll(async () => close?.());
  afterEach(() => jest.restoreAllMocks());

  it('updates optional profile fields and retains inactive links and source history', async () => {
    const supplier = await pricing.createSupplier({ name: 'Source with no manual code' });
    expect(supplier.code).toMatch(/^SUP-/);
    await expect(
      pricing.updateSupplier(supplier.id, {
        city: 'تهران',
        address: 'نشانی آزمایشی',
        website: 'https://example.test',
        preparationDays: 0,
        workingDays: [1, 6],
        pausedUntil: '2027-01-02',
      }),
    ).resolves.toMatchObject({
      preparationDays: 0,
      workingDays: [1, 6],
      pausedUntil: new Date('2027-01-02'),
    });
    const product = await db.product.create({ data: { name: 'History', slug: 'sof015-history' } });
    await pricing.setProductSupplier(product.id, supplier.id, {
      supplierPriceToman: 200,
      isPreferred: true,
    });
    const source = await db.supplierSource.create({
      data: {
        supplierId: supplier.id,
        name: 'Source',
        baseUrl: 'https://example.test',
        hostname: 'example.test',
        crawlerType: 'API',
      },
    });
    await pricing.updateSupplier(supplier.id, { isActive: false, pausedUntil: null });
    await expect(
      db.supplierSource.findUniqueOrThrow({ where: { id: source.id } }),
    ).resolves.toMatchObject({ isActive: false });
    await expect(
      db.productSupplier.findFirst({ where: { productId: product.id } }),
    ).resolves.toMatchObject({
      isActive: false,
      isPreferred: false,
      supplierPriceToman: 200,
    });
    await expect(pricing.setProductSupplier(product.id, supplier.id, {})).rejects.toMatchObject({
      status: 404,
    });
  });

  it('assigns products in one batch, preserves pricing, and serializes concurrent defaults', async () => {
    const first = await pricing.createSupplier({ name: 'First source' });
    const second = await pricing.createSupplier({ name: 'Second source' });
    const product = await db.product.create({
      data: {
        name: 'Variant prices',
        slug: 'sof015-variants',
        salePriceToman: 1000,
        variants: { create: [{ sku: 'SOF015-V-1', salePriceToman: 1200 }, { sku: 'SOF015-V-2' }] },
      },
    });
    const other = await db.product.create({
      data: { name: 'Another product', slug: 'sof015-another' },
    });
    await pricing.setProductSupplier(product.id, second.id, {
      supplierPriceToman: 456,
      priceMode: 'WEIGHTED',
    });
    await expect(
      pricing.bulkAssignProductSupplier({
        productIds: [product.id, other.id],
        supplierId: second.id,
      }),
    ).resolves.toEqual({ count: 2 });
    await expect(
      db.productSupplier.findFirst({ where: { productId: other.id } }),
    ).resolves.toMatchObject({
      supplierId: second.id,
      supplierPriceToman: null,
    });
    await expect(
      db.productSupplier.findFirst({ where: { productId: product.id } }),
    ).resolves.toMatchObject({
      supplierPriceToman: 456,
      priceMode: 'WEIGHTED',
    });
    await Promise.all([
      pricing.setProductSupplier(product.id, first.id, { isPreferred: true }),
      pricing.bulkAssignProductSupplier({
        productIds: [product.id, other.id],
        supplierId: second.id,
        isPreferred: true,
      }),
    ]);
    expect(
      await db.productSupplier.count({ where: { productId: product.id, isPreferred: true } }),
    ).toBe(1);
    expect(
      await db.productVariant.findMany({
        where: { productId: product.id },
        orderBy: { sku: 'asc' },
        select: { salePriceToman: true },
      }),
    ).toEqual([{ salePriceToman: 1200 }, { salePriceToman: null }]);
    await catalog.updateProduct(product.id, {
      supplierIds: [first.id, second.id],
      preferredSupplierId: first.id,
      supplierPreparationDays: 0,
    });
    await expect(pricing.getProductPricing(product.id)).resolves.toMatchObject({
      supplierPreparationDays: 0,
      suppliers: [
        { supplierId: first.id, isPreferred: true },
        { supplierId: second.id, isPreferred: false },
      ],
    });
    await catalog.updateProduct(product.id, { supplierIds: [], preferredSupplierId: null });
    expect(
      await db.productSupplier.count({ where: { productId: product.id, isActive: true } }),
    ).toBe(0);
    expect(await db.productSupplier.count({ where: { productId: product.id } })).toBe(2);
  });

  it('assigns the crawler supplier on import and retains a manual reassignment after recrawl', async () => {
    const actor = await db.user.create({ data: { phone: '+989122001500' } });
    const origin = await pricing.createSupplier({ name: 'Crawler supplier' });
    const manual = await pricing.createSupplier({ name: 'Manual supplier' });
    const source = await db.supplierSource.create({
      data: {
        supplierId: origin.id,
        name: 'Crawler',
        baseUrl: 'https://bsjsilver.com',
        hostname: 'bsjsilver.com',
        crawlerType: 'CUSTOM_ADAPTER',
        adapterKey: 'bsj-silver',
      },
    });
    const crawler = new SupplierImportsService(db, new BsjSilverCrawlerAdapter());
    const crawlInput = {
      supplierSourceId: source.id,
      targetUrl: 'https://bsjsilver.com/product/10611820-item',
    };
    const html = (price: number) =>
      new Response(
        `<script type="application/ld+json">{"@type":"Product","name":"دستبند نقره","sku":"10611820","price":"${price}","priceCurrency":"IRR"}</script>`,
        { headers: { 'Content-Type': 'text/html' } },
      );
    jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(html(12000000))
      .mockResolvedValueOnce(html(14000000));
    const { draft } = await crawler.crawlProduct(crawlInput);
    const product = await catalog.createProduct(
      {
        name: 'Imported bracelet',
        slug: 'sof015-imported',
        kind: 'JEWELRY',
        sizeMode: 'NONE',
        supplierImportDraftId: draft.id,
        salePriceToman: 500,
        variants: [{ sku: 'SOF015-CRAWLED', salePriceToman: 700 }],
      },
      actor.id,
    );
    await expect(pricing.getProductPricing(product.id)).resolves.toMatchObject({
      suppliers: [{ supplierId: origin.id, isPreferred: true, supplierPriceToman: null }],
    });
    await catalog.updateProduct(product.id, {
      supplierIds: [manual.id],
      preferredSupplierId: manual.id,
    });
    await crawler.crawlProduct(crawlInput);
    await expect(pricing.getProductPricing(product.id)).resolves.toMatchObject({
      salePriceToman: 500,
      suppliers: [{ supplierId: manual.id, isPreferred: true, supplierPriceToman: null }],
    });
    await expect(
      db.supplierProductImportDraft.findUniqueOrThrow({ where: { id: draft.id } }),
    ).resolves.toMatchObject({
      productId: product.id,
      supplierRetailPriceToman: 1_400_000,
    });
  });
});
