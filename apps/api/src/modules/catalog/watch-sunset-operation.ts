import { createHash } from 'node:crypto';
import { Prisma } from '../../generated/prisma/client';
import type { PrismaService } from '../../infrastructure/database/prisma.service';
import {
  cancelWatchStockNotices,
  readWatchStockNotices,
} from '../notifications/watch-stock-notice-retirement';

const watchCategorySlugs = ['watch', 'men-watch', 'women-watch', 'couple-watch'];
const watchBrandSlugs = ['casio', 'edifice', 'g-shock', 'pro-trek'];
const queuedCrawlStatuses = ['QUEUED', 'PAUSED'] as const;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type WatchSunsetManifest = {
  sourceId: string;
  productIds: readonly string[];
  variantIds: readonly string[];
  categoryIds: readonly string[];
  brandIds: readonly string[];
  sourceCategoryIds: readonly string[];
};

function normalizeIds(ids: readonly string[]) {
  if (!ids.every((id) => uuid.test(id))) throw new Error('Invalid UUID in watch sunset manifest.');
  const normalized = ids.map((id) => id.toLowerCase()).sort();
  if (new Set(normalized).size !== ids.length)
    throw new Error('Duplicate IDs in watch sunset manifest.');
  return normalized;
}

function normalizeManifest(manifest: WatchSunsetManifest) {
  if (!uuid.test(manifest.sourceId)) throw new Error('Invalid source ID in watch sunset manifest.');
  if (!manifest.productIds.length || !manifest.variantIds.length) {
    throw new Error('The watch sunset manifest must include products and variants.');
  }
  return {
    sourceId: manifest.sourceId.toLowerCase(),
    productIds: normalizeIds(manifest.productIds),
    variantIds: normalizeIds(manifest.variantIds),
    categoryIds: normalizeIds(manifest.categoryIds),
    brandIds: normalizeIds(manifest.brandIds),
    sourceCategoryIds: normalizeIds(manifest.sourceCategoryIds),
  };
}

type Scope = ReturnType<typeof normalizeManifest>;

function sameIds(expected: readonly string[], actual: readonly string[]) {
  const sorted = [...actual].sort();
  return expected.length === sorted.length && expected.every((id, index) => id === sorted[index]);
}

async function inspectWatchSunset(tx: Prisma.TransactionClient, scope: Scope) {
  const { sourceId, productIds, variantIds, categoryIds, brandIds, sourceCategoryIds } = scope;
  const source = await tx.supplierSource.findUnique({
    where: { id: sourceId },
    select: { hostname: true, adapterKey: true, supplierId: true, isActive: true, deletedAt: true },
  });
  const linkedDrafts = await tx.supplierProductImportDraft.findMany({
    where: { supplierSourceId: sourceId, productId: { not: null } },
    select: { id: true, productId: true, status: true },
    orderBy: { id: 'asc' },
  });
  const products = await tx.product.findMany({
    where: { id: { in: productIds } },
    select: {
      id: true,
      slug: true,
      status: true,
      kind: true,
      deletedAt: true,
      seoCanonicalPath: true,
      seoNoIndex: true,
      suppliers: {
        where: { supplierId: { not: source?.supplierId }, isActive: true },
        select: { supplierId: true },
        orderBy: { supplierId: 'asc' },
      },
    },
    orderBy: { id: 'asc' },
  });
  const variants = await tx.productVariant.findMany({
    where: { productId: { in: productIds } },
    select: { id: true, productId: true, isActive: true, deletedAt: true },
    orderBy: { id: 'asc' },
  });
  const categories = await tx.category.findMany({
    where: { slug: { in: watchCategorySlugs } },
    select: {
      id: true,
      slug: true,
      isActive: true,
      deletedAt: true,
      seoCanonicalPath: true,
      seoNoIndex: true,
    },
    orderBy: { id: 'asc' },
  });
  const brands = await tx.brand.findMany({
    where: { slug: { in: watchBrandSlugs } },
    select: {
      id: true,
      slug: true,
      isActive: true,
      deletedAt: true,
      seoCanonicalPath: true,
      seoNoIndex: true,
    },
    orderBy: { id: 'asc' },
  });
  const sourceCategories = await tx.supplierSourceCategory.findMany({
    where: { supplierSourceId: sourceId },
    select: { id: true, isActive: true, catalogCategoryId: true },
    orderBy: { id: 'asc' },
  });
  const externalTaxonomyUsers = await tx.product.findMany({
    where: {
      id: { notIn: productIds },
      status: 'ACTIVE',
      deletedAt: null,
      OR: [
        { brandId: { in: brandIds } },
        { primaryCategoryId: { in: categoryIds } },
        { categories: { some: { categoryId: { in: categoryIds } } } },
      ],
    },
    select: { id: true },
    orderBy: { id: 'asc' },
  });
  const externalChildren = await tx.category.findMany({
    where: {
      id: { notIn: categoryIds },
      isActive: true,
      deletedAt: null,
      parentId: { in: categoryIds },
    },
    select: { id: true },
    orderBy: { id: 'asc' },
  });
  const externalBundles = await tx.productVariant.findMany({
    where: {
      productId: { notIn: productIds },
      isActive: true,
      deletedAt: null,
      product: { status: 'ACTIVE', deletedAt: null },
      bundleComponents: { some: { componentVariantId: { in: variantIds } } },
    },
    select: { id: true },
    orderBy: { id: 'asc' },
  });
  const schedule = await tx.supplierCrawlSchedule.findUnique({
    where: { supplierSourceId: sourceId },
    select: { id: true, isEnabled: true, nextRunAt: true },
  });
  const crawlRuns = await tx.supplierCrawlRun.findMany({
    where: { supplierSourceId: sourceId, status: { in: [...queuedCrawlStatuses, 'RUNNING'] } },
    select: { id: true, status: true },
    orderBy: { id: 'asc' },
  });
  const orders = await tx.order.findMany({
    where: {
      items: {
        some: {
          OR: [
            { variantId: { in: variantIds } },
            { variant: { bundleComponents: { some: { componentVariantId: { in: variantIds } } } } },
          ],
        },
      },
    },
    select: {
      id: true,
      status: true,
      payment: {
        select: {
          status: true,
          attempts: {
            where: {
              OR: [
                {
                  status: {
                    in: ['CREATED', 'REDIRECTED', 'AWAITING_REVIEW', 'RECONCILIATION_REQUIRED'],
                  },
                },
                { reconciliation: { status: 'OPEN' } },
              ],
            },
            select: { id: true },
            orderBy: { id: 'asc' },
          },
        },
      },
    },
    orderBy: { id: 'asc' },
  });
  const inventory = await tx.inventory.findMany({
    where: { variantId: { in: variantIds } },
    select: { id: true, onHand: true, reserved: true },
    orderBy: { id: 'asc' },
  });
  const site = await tx.siteSettings.findUnique({
    where: { id: 'site' },
    select: { headerCategoryIds: true },
  });
  const featuredCategories = await tx.homepageFeaturedCategory.findMany({
    where: { categoryId: { in: categoryIds } },
    select: { categoryId: true, priority: true },
    orderBy: { categoryId: 'asc' },
  });
  const popularProducts = await tx.homepagePopularProduct.findMany({
    where: { productId: { in: productIds } },
    select: { productId: true, priority: true },
    orderBy: { productId: 'asc' },
  });
  const featuredBrands = await tx.homepageFeaturedBrand.findMany({
    where: { brandId: { in: brandIds } },
    select: { brandId: true, priority: true },
    orderBy: { brandId: 'asc' },
  });
  const urls = [
    ...products.map(({ id, slug, status, deletedAt, seoCanonicalPath, seoNoIndex }) => ({
      id,
      path: `/products/${slug}`,
      published: status === 'ACTIVE' && deletedAt === null,
      seoCanonicalPath,
      seoNoIndex,
    })),
    ...categories.map(({ id, slug, isActive, deletedAt, seoCanonicalPath, seoNoIndex }) => ({
      id,
      path: `/categories/${slug}`,
      published: isActive && deletedAt === null,
      seoCanonicalPath,
      seoNoIndex,
    })),
    ...brands.map(({ id, slug, isActive, deletedAt, seoCanonicalPath, seoNoIndex }) => ({
      id,
      path: `/brands/${slug}`,
      published: isActive && deletedAt === null,
      seoCanonicalPath,
      seoNoIndex,
    })),
  ];
  const paths = [
    ...new Set(
      urls.flatMap(({ path, seoCanonicalPath }) =>
        seoCanonicalPath ? [path, seoCanonicalPath] : [path],
      ),
    ),
  ];
  const redirects = await tx.seoRedirect.findMany({
    where: {
      OR: [
        { entityType: 'PRODUCT', entityId: { in: productIds } },
        { entityType: 'CATEGORY', entityId: { in: categoryIds } },
        { entityType: 'BRAND', entityId: { in: brandIds } },
        { sourcePath: { in: paths } },
        { destinationPath: { in: paths } },
      ],
    },
    select: { id: true, entityType: true, entityId: true, sourcePath: true, destinationPath: true },
    orderBy: { id: 'asc' },
  });
  const stockNotices = await readWatchStockNotices(tx, productIds);

  const blockers: string[] = [];
  if (source?.hostname !== 'saatyek.com' || source.adapterKey !== 'saatyek-watch') {
    blockers.push('SOURCE_IDENTITY_MISMATCH');
  }
  if (
    !sameIds(
      productIds,
      products.map(({ id }) => id),
    ) ||
    !sameIds(
      productIds,
      linkedDrafts.flatMap(({ productId }) => (productId ? [productId] : [])),
    ) ||
    linkedDrafts.some(({ status }) => status !== 'IMPORTED')
  ) {
    blockers.push('PRODUCT_SCOPE_MISMATCH');
  }
  if (
    !sameIds(
      variantIds,
      variants.map(({ id }) => id),
    )
  )
    blockers.push('VARIANT_SCOPE_MISMATCH');
  if (
    !sameIds(
      categoryIds,
      categories.map(({ id }) => id),
    )
  )
    blockers.push('CATEGORY_SCOPE_MISMATCH');
  if (
    !sameIds(
      brandIds,
      brands.map(({ id }) => id),
    )
  )
    blockers.push('BRAND_SCOPE_MISMATCH');
  if (
    !sameIds(
      sourceCategoryIds,
      sourceCategories.map(({ id }) => id),
    )
  ) {
    blockers.push('SOURCE_CATEGORY_SCOPE_MISMATCH');
  }
  if (products.some(({ kind }) => kind !== null && kind !== 'WATCH')) {
    blockers.push('PRODUCT_KIND_CONFLICT');
  }
  if (products.some(({ suppliers }) => suppliers.length)) blockers.push('SHARED_SUPPLIER');
  if (externalTaxonomyUsers.length || externalChildren.length) blockers.push('SHARED_TAXONOMY');
  if (externalBundles.length) blockers.push('ACTIVE_EXTERNAL_BUNDLE');
  if (crawlRuns.some(({ status }) => status === 'RUNNING')) blockers.push('RUNNING_CRAWL');
  if (orders.some(({ status }) => status === 'PENDING_PAYMENT')) blockers.push('PENDING_PAYMENT');
  if (
    orders.some(
      ({ payment }) =>
        payment &&
        (['PENDING', 'AWAITING_REVIEW', 'RECONCILIATION_REQUIRED'].includes(payment.status) ||
          payment.attempts.length > 0),
    )
  ) {
    blockers.push('UNRESOLVED_PAYMENT');
  }
  if (inventory.some(({ reserved }) => reserved !== 0)) blockers.push('RESERVED_STOCK');
  if (stockNotices.blockers.length) blockers.push('UNRESOLVED_STOCK_NOTICE');

  const headerCategoryIds = site?.headerCategoryIds.filter((id) => !categoryIds.includes(id));
  const alreadyApplied =
    blockers.length === 0 &&
    source?.isActive === false &&
    source.deletedAt !== null &&
    products.every(({ status, kind }) => status === 'ARCHIVED' && kind === 'WATCH') &&
    [...variants, ...categories, ...brands, ...sourceCategories].every(
      ({ isActive }) => !isActive,
    ) &&
    (!schedule || (!schedule.isEnabled && schedule.nextRunAt === null)) &&
    crawlRuns.length === 0 &&
    headerCategoryIds?.length === site?.headerCategoryIds.length &&
    featuredCategories.length === 0 &&
    popularProducts.length === 0 &&
    featuredBrands.length === 0 &&
    stockNotices.subscriptions.every(({ status }) => status !== 'ACTIVE' && status !== 'QUEUED') &&
    stockNotices.events.every(({ status }) => status === 'SKIPPED' || status === 'SENT');

  const fingerprint = createHash('sha256')
    .update(
      JSON.stringify({
        scope,
        source,
        linkedDrafts,
        products,
        variants,
        categories,
        brands,
        sourceCategories,
        externalTaxonomyUsers,
        externalChildren,
        externalBundles,
        schedule,
        crawlRuns,
        orders,
        inventory,
        site,
        featuredCategories,
        popularProducts,
        featuredBrands,
        redirects,
        stockNotices,
      }),
    )
    .digest('hex');

  return {
    fingerprint,
    blockers,
    alreadyApplied,
    source,
    headerCategoryIds,
    headerChanged: headerCategoryIds?.length !== site?.headerCategoryIds.length,
    urls,
    redirects,
    inventory,
    orders,
    stockNotices,
    placements: {
      headerCategoryIds: site?.headerCategoryIds.filter((id) => categoryIds.includes(id)) ?? [],
      featuredCategories,
      popularProducts,
      featuredBrands,
    },
  };
}

function countByStatus(rows: readonly { status: string }[]) {
  const counts: Record<string, number> = {};
  for (const { status } of rows) counts[status] = (counts[status] ?? 0) + 1;
  return counts;
}

export async function readWatchSunsetPreflight(db: PrismaService, sourceId: string) {
  if (!uuid.test(sourceId)) throw new Error('INVALID_WATCH_SUNSET_SOURCE_ID');
  return db.$transaction(
    async (tx) => {
      await tx.$executeRaw`SET TRANSACTION READ ONLY`;
      const source = await tx.supplierSource.findUnique({
        where: { id: sourceId },
        select: {
          id: true,
          hostname: true,
          adapterKey: true,
          importDrafts: { where: { productId: { not: null } }, select: { productId: true } },
          categories: { select: { id: true } },
        },
      });
      if (source?.hostname !== 'saatyek.com' || source.adapterKey !== 'saatyek-watch') {
        throw new Error('SOURCE_IDENTITY_MISMATCH');
      }
      const productIds = source.importDrafts.flatMap(({ productId }) =>
        productId ? [productId] : [],
      );
      const variants = await tx.productVariant.findMany({
        where: { productId: { in: productIds } },
        select: { id: true },
      });
      const categories = await tx.category.findMany({
        where: { slug: { in: watchCategorySlugs } },
        select: { id: true },
      });
      const brands = await tx.brand.findMany({
        where: { slug: { in: watchBrandSlugs } },
        select: { id: true },
      });
      const manifest = normalizeManifest({
        sourceId: source.id,
        productIds,
        variantIds: variants.map(({ id }) => id),
        categoryIds: categories.map(({ id }) => id),
        brandIds: brands.map(({ id }) => id),
        sourceCategoryIds: source.categories.map(({ id }) => id),
      });
      const review = await inspectWatchSunset(tx, manifest);
      const drafts = await tx.supplierProductImportDraft.groupBy({
        by: ['status'],
        where: { supplierSourceId: sourceId },
        _count: { _all: true },
        orderBy: { status: 'asc' },
      });
      const sourceChanges = await tx.supplierProductSourceChange.count({
        where: { draft: { supplierSourceId: sourceId } },
      });
      const crawlRuns = await tx.supplierCrawlRun.groupBy({
        by: ['status'],
        where: { supplierSourceId: sourceId },
        _count: { _all: true },
        orderBy: { status: 'asc' },
      });
      const inventoryMovements = await tx.inventoryMovement.count({
        where: { inventory: { variantId: { in: manifest.variantIds } } },
      });
      const bsjSources = await tx.supplierSource.findMany({
        where: { hostname: 'bsjsilver.com' },
        select: {
          id: true,
          adapterKey: true,
          isActive: true,
          deletedAt: true,
          _count: { select: { importDrafts: true, categories: true, crawlRuns: true } },
        },
        orderBy: { id: 'asc' },
      });
      return {
        manifest,
        fingerprint: review.fingerprint,
        blockers: review.blockers,
        alreadyApplied: review.alreadyApplied,
        source: review.source,
        drafts,
        sourceChanges,
        crawlRuns,
        bsjSources,
        ordersByStatus: countByStatus(review.orders),
        inventory: {
          rows: review.inventory.length,
          onHand: review.inventory.reduce((total, { onHand }) => total + onHand, 0),
          reserved: review.inventory.reduce((total, { reserved }) => total + reserved, 0),
          movements: inventoryMovements,
        },
        subscriptionsByStatus: countByStatus(review.stockNotices.subscriptions),
        outboxByStatus: countByStatus(review.stockNotices.events),
        placements: review.placements,
        urls: review.urls,
        redirects: review.redirects,
      };
    },
    { isolationLevel: 'RepeatableRead', timeout: 30_000 },
  );
}

export async function previewWatchSunset(db: PrismaService, manifest: WatchSunsetManifest) {
  const scope = normalizeManifest(manifest);
  return db.$transaction(
    async (tx) => {
      await tx.$executeRaw`SET TRANSACTION READ ONLY`;
      const { fingerprint, blockers, alreadyApplied, redirects } = await inspectWatchSunset(
        tx,
        scope,
      );
      return { fingerprint, blockers, alreadyApplied, redirects };
    },
    { isolationLevel: 'RepeatableRead' },
  );
}

export async function applyWatchSunset(
  db: PrismaService,
  manifest: WatchSunsetManifest,
  fingerprint: string,
) {
  const scope = normalizeManifest(manifest);
  if (!/^[0-9a-f]{64}$/.test(fingerprint)) throw new Error('Invalid watch sunset fingerprint.');
  const { sourceId, productIds, variantIds, categoryIds, brandIds, sourceCategoryIds } = scope;
  return db.$transaction(
    async (tx) => {
      await tx.$queryRaw`
      SELECT "id" FROM "supplier_sources" WHERE "id" = ${sourceId}::uuid FOR NO KEY UPDATE
    `;
      await tx.$queryRaw`
      SELECT "id" FROM "supplier_crawl_runs"
      WHERE "supplierSourceId" = ${sourceId}::uuid AND "status" IN ('QUEUED', 'PAUSED', 'RUNNING')
      ORDER BY "id" FOR NO KEY UPDATE
    `;
      await tx.$queryRaw`
      SELECT "id" FROM "products"
      WHERE "id" IN (${Prisma.join(productIds.map((id) => Prisma.sql`${id}::uuid`))})
      ORDER BY "id" FOR NO KEY UPDATE
    `;
      const review = await inspectWatchSunset(tx, scope);
      if (review.blockers.length) throw new Error(review.blockers.join(', '));
      if (review.alreadyApplied) return { outcome: 'already-applied' } as const;
      if (review.fingerprint !== fingerprint) throw new Error('STALE_WATCH_SUNSET_PREVIEW');

      const now = new Date();
      await tx.supplierSource.update({
        where: { id: sourceId },
        data: { isActive: false, deletedAt: review.source?.deletedAt ?? now },
      });
      await tx.supplierCrawlSchedule.updateMany({
        where: {
          supplierSourceId: sourceId,
          OR: [{ isEnabled: true }, { nextRunAt: { not: null } }],
        },
        data: { isEnabled: false, nextRunAt: null },
      });
      await tx.supplierCrawlRun.updateMany({
        where: { supplierSourceId: sourceId, status: { in: [...queuedCrawlStatuses] } },
        data: { status: 'CANCELLED', finishedAt: now, errorMessage: 'SUPPLIER_SOURCE_RETIRED' },
      });
      await tx.supplierSourceCategory.updateMany({
        where: { id: { in: sourceCategoryIds }, isActive: true },
        data: { isActive: false },
      });

      await tx.product.updateMany({
        where: {
          id: { in: productIds },
          OR: [{ status: { not: 'ARCHIVED' } }, { kind: { not: 'WATCH' } }, { kind: null }],
        },
        data: { status: 'ARCHIVED', kind: 'WATCH' },
      });
      await tx.productVariant.updateMany({
        where: { id: { in: variantIds }, isActive: true },
        data: { isActive: false },
      });
      await tx.category.updateMany({
        where: { id: { in: categoryIds }, isActive: true },
        data: { isActive: false },
      });
      await tx.brand.updateMany({
        where: { id: { in: brandIds }, isActive: true },
        data: { isActive: false },
      });

      if (review.headerChanged && review.headerCategoryIds) {
        await tx.siteSettings.update({
          where: { id: 'site' },
          data: { headerCategoryIds: review.headerCategoryIds },
        });
      }
      await tx.homepageFeaturedCategory.deleteMany({ where: { categoryId: { in: categoryIds } } });
      await tx.homepagePopularProduct.deleteMany({ where: { productId: { in: productIds } } });
      await tx.homepageFeaturedBrand.deleteMany({ where: { brandId: { in: brandIds } } });

      const stockNotices = await cancelWatchStockNotices(tx, productIds, now);
      return { outcome: 'applied', stockNotices } as const;
      // Read after the locks so a reservation committed while we waited is visible.
    },
    { isolationLevel: 'ReadCommitted', timeout: 30_000 },
  );
}
