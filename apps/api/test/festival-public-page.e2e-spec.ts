import { ConfigService } from '@nestjs/config';
import { resolveHumanAuditEvent } from '../src/modules/audit/audit-event';
import { CampaignLandingsService } from '../src/modules/campaigns/campaign-landings.service';
import { festivalPublication } from '../src/modules/campaigns/festival-publication';
import { CatalogService } from '../src/modules/catalog/catalog.service';
import { PublicMediaUrlService } from '../src/modules/catalog/public-media-url.service';
import { assertAvailableCampaignDestination } from '../src/modules/growth-attribution/campaign-destination';
import { createIsolatedTestDatabase } from './support/isolated-test-database';

it('keeps a recurring public path across editions, schedules prelaunch, audits indexing settings and moves aliases in one hop', async () => {
  const { db, close } = await createIsolatedTestDatabase();
  try {
    const media = new PublicMediaUrlService(
      new ConfigService({ MEDIA_PUBLIC_BASE_URL: 'https://media.example.test' }),
    );
    const landings = new CampaignLandingsService(db, new CatalogService(db, media), media);
    const now = new Date();
    const earlier = new Date(+now - 3_600_000);
    const later = new Date(+now + 3_600_000);
    const owner = await db.user.create({ data: { phone: '+982100004141' } });
    const warehouse = await db.warehouse.create({
      data: { code: 'seo-fixture', name: 'انبار سئو', isDefault: true },
    });
    const product = await db.product.create({
      data: {
        slug: 'seo-edition-product',
        name: 'انگشتر مجموعه',
        status: 'ACTIVE',
        salePriceToman: 200_000,
        variants: {
          create: {
            sku: 'SEO-RING',
            inventories: { create: { warehouseId: warehouse.id, onHand: 3 } },
          },
        },
      },
    });
    const image = await db.media.create({
      data: {
        storageKey: 'campaigns/seo-edition.webp',
        mimeType: 'image/webp',
        sizeBytes: 120,
        altText: 'پوستر جشنواره',
      },
    });
    const slug = 'seo-recurring';
    const createEdition = async (label: string, publicSlug = slug) => {
      await db.campaignLinkIdentity.create({ data: { id: label, campaign: label } });
      return db.campaign.create({
        data: {
          slug: label,
          trackingId: label,
          kind: 'FESTIVAL',
          name: label,
          goal: 'آزمون انتشار',
          message: 'دورهٔ آزمایشی',
          channel: 'festival',
          startsAt: later,
          endsAt: new Date(+later + 3_600_000),
          ownerId: owner.id,
          allProducts: true,
          budgetToman: 0,
          landing: {
            create: {
              slug: publicSlug,
              seoMode: 'RECURRING',
              title: label,
              story: 'معرفی مستقل این جشنوارهٔ آزمایشی برای بررسی نسخهٔ عمومی.',
              collectionMode: 'MANUAL',
              manualProductIds: [product.id],
              filters: {},
            },
          },
        },
        include: { landing: { include: { placements: true } } },
      });
    };
    const previous = await createEdition('seo-earlier-edition');
    const current = await createEdition('seo-current-edition');
    const upcoming = await createEdition('seo-private-draft', 'seo-private');
    const publish = async (
      { id, landing, ...campaign }: typeof current,
      status: 'ACTIVE' | 'ENDED',
    ) => {
      const startsAt = status === 'ENDED' ? new Date(+earlier - 3_600_000) : earlier;
      const endsAt = status === 'ENDED' ? earlier : later;
      const snapshot = festivalPublication({ ...campaign, id, status, startsAt, endsAt }, landing!);
      await db.campaign.update({ where: { id }, data: { status, startsAt, endsAt } });
      await db.campaignRevision.create({
        data: {
          campaignId: id,
          version: campaign.revision,
          action: 'PUBLISH',
          snapshot: { publishedLanding: snapshot },
        },
      });
      await db.campaignLanding.update({
        where: { campaignId: id },
        data: { publication: snapshot },
      });
      return snapshot;
    };
    await publish(previous, 'ENDED');
    const edit = async (
      campaignId: string,
      change: Partial<Parameters<typeof landings.saveFestivalPublicPage>[1]> = {},
    ) => {
      const row = await landings.festivalPublicPageEditor(campaignId);
      return landings.saveFestivalPublicPage(campaignId, {
        expectedUpdatedAt: row.updatedAt,
        slug: row.slug,
        seoTitle: 'عنوان سئوی اختصاصی',
        seoDescription: 'توضیح صفحه در نتیجهٔ جست‌وجو',
        shareImageId: image.id,
        prelaunchEnabled: true,
        approveIndexing: false,
        confirmPathChange: false,
        ...change,
      });
    };

    await edit(upcoming.id);
    await expect(landings.publicLanding('seo-private', 1, now)).rejects.toThrow('not found');
    await expect(landings.publicLanding(slug, 1, now)).resolves.toMatchObject({
      active: false,
      title: previous.name,
      seo: { indexable: false },
    });
    await db.campaign.update({ where: { id: current.id }, data: { status: 'SCHEDULED' } });
    await expect(landings.publicLanding(slug, 1, now)).resolves.toMatchObject({
      title: previous.name,
    });
    await expect(edit(current.id, { approveIndexing: true })).rejects.toThrow('active recurring');
    await edit(current.id);
    await expect(landings.publicLanding(slug, 1, now)).resolves.toMatchObject({
      upcomingStartsAt: later.toISOString(),
      active: false,
      title: current.name,
      products: { total: 0, items: [] },
      ctaPath: '/products',
      seo: { indexable: false },
    });
    await expect(landings.publicLanding(slug, 2, now)).rejects.toThrow('not found');
    await expect(landings.publicLanding(slug, 1, now, {}, true)).rejects.toThrow('not found');
    await expect(
      db.$transaction((tx) =>
        assertAvailableCampaignDestination(
          tx,
          new URL(`https://www.example.test/campaigns/${slug}`),
          now,
        ),
      ),
    ).resolves.toBeUndefined();

    const snapshot = await publish(current, 'ACTIVE');
    await expect(landings.publicLanding(slug, 1, now)).resolves.toMatchObject({
      active: true,
      title: current.name,
      seo: { indexable: false },
      products: { total: 1 },
    });
    expect((await landings.sitemap(now)).entries).toEqual([]);
    const currentSettings = await landings.festivalPublicPageEditor(current.id);
    const reviewed = await edit(current.id, { approveIndexing: true });
    expect(
      resolveHumanAuditEvent(
        reviewed,
        { action: 'PUT /campaigns/:id/public-page', resource: 'campaigns', method: 'PUT' },
        'SUCCESS',
      ).changes,
    ).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          field: 'seoApprovedRevision',
          before: null,
          after: current.revision,
        }),
      ]),
    );
    await expect(landings.publicLanding(slug, 1, now)).resolves.toMatchObject({
      slug,
      seo: { title: 'عنوان سئوی اختصاصی', indexable: true, shareImage: { id: image.id } },
    });
    expect((await landings.sitemap(now)).entries).toMatchObject([{ slug }]);
    await expect(
      edit(current.id, { expectedUpdatedAt: currentSettings.updatedAt }),
    ).rejects.toThrow('Reload');
    await expect(
      edit(current.id, { slug: 'seo-private', confirmPathChange: true }),
    ).rejects.toThrow('another public page');
    await expect(edit(current.id, { slug: 'seo-interim' })).rejects.toThrow('Confirm');
    await edit(current.id, { slug: 'seo-interim', confirmPathChange: true, approveIndexing: true });
    await edit(current.id, { slug: 'seo-final', confirmPathChange: true, approveIndexing: true });
    for (const old of [slug, 'seo-interim']) {
      await expect(landings.publicFestivalRedirect(old, now)).resolves.toEqual({
        destinationPath: '/campaigns/seo-final',
        permanent: true,
      });
      await expect(landings.publicLanding(old, 1, now)).rejects.toThrow('not found');
    }
    await expect(landings.publicFestivalRedirect('seo-final', now)).rejects.toThrow('not found');
    await expect(landings.publicLanding('seo-final', 1, now)).resolves.toMatchObject({
      slug: 'seo-final',
      seo: { indexable: true },
    });
    expect((await landings.sitemap(now)).entries).toMatchObject([{ slug: 'seo-final' }]);
    expect(
      await db.campaignLanding.findUnique({ where: { campaignId: current.id } }),
    ).toMatchObject({
      publication: snapshot,
    });
    expect(
      await db.campaignLanding.findUnique({ where: { campaignId: previous.id } }),
    ).toMatchObject({ slug: 'seo-final' });
    expect(await db.campaign.findUnique({ where: { id: current.id } })).toMatchObject({
      slug: current.slug,
      trackingId: current.trackingId,
    });

    await db.product.update({ where: { id: product.id }, data: { status: 'DRAFT' } });
    await expect(landings.publicLanding('seo-final', 1, now)).resolves.toMatchObject({
      seo: { indexable: false },
    });
    expect((await landings.sitemap(now)).entries).toEqual([]);
    await db.campaign.updateMany({
      where: { id: { in: [previous.id, current.id] } },
      data: { status: 'ENDED', archivedAt: now },
    });
    await expect(landings.publicLanding('seo-final', 1, now)).resolves.toMatchObject({
      historicalStatus: 'ENDED',
      products: { total: 0 },
      ctaPath: '/products',
    });
    await expect(landings.publicFestivalRedirect(slug, now)).resolves.toMatchObject({
      destinationPath: '/campaigns/seo-final',
    });
  } finally {
    await close();
  }
});
