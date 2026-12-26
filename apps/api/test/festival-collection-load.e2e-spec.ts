import { ConfigService } from '@nestjs/config';

import { Prisma } from '../src/generated/prisma/client';
import { CampaignLandingsService } from '../src/modules/campaigns/campaign-landings.service';
import { festivalLandingMemberQuery } from '../src/modules/campaigns/festival-membership';
import { buildPublicCatalogFacetsQuery } from '../src/modules/catalog/catalog-facets-query';
import { CatalogService } from '../src/modules/catalog/catalog.service';
import { PublicMediaUrlService } from '../src/modules/catalog/public-media-url.service';
import { createIsolatedTestDatabase } from './support/isolated-test-database';

const loadTest = process.env.MCR_FESTIVAL_LOAD === '1' ? it : it.skip;

type PlanNode = {
  'CTE Name'?: string;
  'Actual Rows': number;
  'Actual Loops': number;
  'Rows Removed by Filter'?: number;
  'Shared Hit Blocks': number;
  'Temp Written Blocks': number;
  Plans?: PlanNode[];
};

function variantLookups(node: PlanNode): number[] {
  const children = (node.Plans ?? []).flatMap(variantLookups);
  if (node['CTE Name'] !== 'result_variants') return children;
  return [
    (node['Actual Rows'] + (node['Rows Removed by Filter'] ?? 0)) * node['Actual Loops'],
    ...children,
  ];
}

loadTest('measures publication and parallel reads over a 3,200-product festival', async () => {
  const { db, close } = await createIsolatedTestDatabase();
  try {
    const media = new PublicMediaUrlService(new ConfigService());
    const landings = new CampaignLandingsService(db, new CatalogService(db, media), media);
    const owner = await db.user.create({ data: { phone: '+982100004343' } });
    const warehouse = await db.warehouse.create({
      data: { code: 'festival-load', name: 'انبار آزمون', isDefault: true },
    });
    const size = 3200;
    await db.$executeRaw`
      INSERT INTO products (id, name, slug, status, "salePriceToman", "updatedAt")
      SELECT gen_random_uuid(), 'آزمون مجموعهٔ جشنواره ' || i, 'load-festival-' || i, 'ACTIVE', 700000 + i, now()
      FROM generate_series(1, ${size}) AS i
    `;
    await db.$executeRaw`
      INSERT INTO product_variants (id, "productId", sku, "updatedAt")
      SELECT gen_random_uuid(), product.id, product.slug || '-' || variant.number, now()
      FROM products product CROSS JOIN generate_series(1, 3) AS variant(number)
    `;
    await db.$executeRaw`
      INSERT INTO inventory (id, "variantId", "warehouseId", "onHand", "updatedAt")
      SELECT gen_random_uuid(), id, ${warehouse.id}::uuid, 3, now() FROM product_variants
    `;
    await db.$executeRaw`ANALYZE`;
    const now = new Date();
    const slug = 'festival-collection-load';
    await db.campaignLinkIdentity.create({ data: { id: slug, campaign: slug } });
    const festival = await db.campaign.create({
      data: {
        slug,
        trackingId: slug,
        kind: 'FESTIVAL',
        status: 'ENDED',
        name: 'آزمون ظرفیت جشنواره',
        message: 'آزمون',
        goal: 'سنجش عملکرد',
        channel: 'email',
        startsAt: new Date(+now - 3_600_000),
        endsAt: now,
        allProducts: true,
        budgetToman: 0,
        ownerId: owner.id,
        landing: {
          create: {
            slug,
            title: 'جشنوارهٔ آزمون',
            story: 'معرفی مجموعه برای سنجش ظرفیت.',
            seoMode: 'RECURRING',
            collectionMode: 'FILTERED',
            filters: {},
          },
        },
      },
      include: { landing: true },
    });
    const landing = festival.landing!;
    const start = performance.now();
    await db.$transaction(async (tx) => {
      const result = await landings.recordPublication(tx, festival);
      await tx.campaignRevision.create({
        data: {
          campaignId: festival.id,
          version: festival.revision,
          action: 'PUBLISH',
          snapshot: { publishedLanding: result.publishedLanding },
        },
      });
    });
    const publicationMs = performance.now() - start;
    expect(await db.festivalPublishedMember.count()).toBe(size);
    await db.$executeRaw`ANALYZE festival_published_members`;

    const listQuery = buildPublicCatalogFacetsQuery(
      { page: 2, pageSize: 24, minPriceToman: 1 },
      undefined,
      {
        allProducts: true,
        productIds: [],
        categoryIds: [],
        minimumQuantity: 1,
        members: Prisma.sql`SELECT "productId" AS id FROM festival_published_members
        WHERE "campaignId" = ${festival.id}::uuid AND revision = ${festival.revision}`,
      },
    );
    async function explain(query: Prisma.Sql) {
      const [row] = await db.$queryRaw<
        { 'QUERY PLAN': { Plan: PlanNode; 'Execution Time': number }[] }[]
      >`
        EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ${query}
      `;
      const [plan] = row['QUERY PLAN'];
      const root = plan.Plan;
      return {
        executionMs: plan['Execution Time'],
        sharedHitBlocks: root['Shared Hit Blocks'],
        temporaryWrittenBlocks: root['Temp Written Blocks'],
        variantLookups: variantLookups(root).reduce((total, count) => total + count, 0),
      };
    }
    const membership = await explain(festivalLandingMemberQuery(festival, landing));
    const page = await explain(listQuery);
    const readsStart = performance.now();
    const pages = await Promise.all(
      [1, 2, 3, 4].map((number) => landings.publicLanding(slug, number, now)),
    );
    const readsMs = performance.now() - readsStart;
    expect(
      pages.every(({ products }) => products.total === size && products.items.length === 24),
    ).toBe(true);
    expect(new Set(pages.flatMap(({ products }) => products.items.map(({ id }) => id))).size).toBe(
      96,
    );
    process.stdout.write(
      `Festival load: ${JSON.stringify({ products: size, publicationMs, readsMs, membership, page })}\n`,
    );
  } finally {
    await close();
  }
});
