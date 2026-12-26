import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import { formatTehranDate } from '../src/modules/campaigns/campaign-calendar';
import { CampaignLandingsService } from '../src/modules/campaigns/campaign-landings.service';
import { CampaignsService } from '../src/modules/campaigns/campaigns.service';
import type { CampaignTransitionDto } from '../src/modules/campaigns/dto/campaign.dto';
import { CatalogService } from '../src/modules/catalog/catalog.service';
import { PublicMediaUrlService } from '../src/modules/catalog/public-media-url.service';
import { createIsolatedTestDatabase } from './support/isolated-test-database';

it('coordinates the festival and its linked activities across pause, resume, extension and expiry', async () => {
  const { db, close } = await createIsolatedTestDatabase();
  try {
    const config = new ConfigService();
    const media = new PublicMediaUrlService(config);
    const landings = new CampaignLandingsService(db, new CatalogService(db, media), media);
    const campaigns = new CampaignsService(db, media, landings);
    const owner = await db.user.create({ data: { phone: '+982100004817' } });
    const warehouse = await db.warehouse.create({
      data: { code: 'mcr-t17', name: 'انبار آزمون', isDefault: true },
    });
    const product = await db.product.create({
      data: {
        slug: 'mcr-t17-ring',
        name: 'انگشتر آزمون',
        status: 'ACTIVE',
        salePriceToman: 500_000,
        variants: {
          create: {
            sku: 'MCR-T17-RING',
            inventories: { create: { warehouseId: warehouse.id, onHand: 3 } },
          },
        },
      },
    });
    const minute = 60_000;
    const base = Math.floor(Date.now() / minute) * minute;
    const past = new Date(base - 3 * minute);
    const end = new Date(base + 30 * minute);
    const pausedExtensionEnd = new Date(base + 40 * minute);
    const newEnd = new Date(base + 45 * minute);
    const laterEnd = new Date(base + 60 * minute);
    const draft = {
      activityVersion: 2 as const,
      name: 'فعالیت آزمون',
      goal: 'آزمون هماهنگی',
      message: 'عرضهٔ آزمایشی',
      budgetToman: 0,
      allProducts: true,
      productSlugs: [],
      categorySlugs: [],
      startsTehran: formatTehranDate(past),
      endsTehran: formatTehranDate(end),
      bannerEnabled: false,
      bannerPriority: 0,
    };
    async function festival(slug: string, startsAt: Date, endsAt: Date) {
      const current = await campaigns.create(
        {
          ...draft,
          slug,
          kind: 'FESTIVAL',
          startsTehran: formatTehranDate(startsAt),
          endsTehran: formatTehranDate(endsAt),
        },
        owner.id,
      );
      await landings.save(
        current.id,
        {
          expectedRevision: current.revision,
          slug,
          seoMode: 'RECURRING',
          title: current.name,
          story: 'معرفی جشنواره',
          collectionMode: 'MANUAL',
          manualProductSlugs: [product.slug],
          filters: {},
          placements: [],
        },
        owner.id,
      );
      return current.id;
    }
    async function move(id: string, action: CampaignTransitionDto['action'], endsTehran?: string) {
      const { revision } = await campaigns.detail(id, 1);
      return campaigns.transition(
        id,
        { action, expectedRevision: revision, requestId: randomUUID(), endsTehran },
        owner.id,
      );
    }
    const id = await festival('mcr-t17-festival', past, end);
    const reserved = await festival('mcr-t17-next', newEnd, laterEnd);
    const sale = await campaigns.create(
      {
        ...draft,
        slug: 'mcr-t17-sale',
        managementPurpose: 'SALES',
        salesFestivalId: id,
      },
      owner.id,
    );
    const marketing = (
      slug: string,
      links: { relatedFestivalId?: string; relatedSalesCampaignId?: string },
      destinationPath = '/products',
    ) =>
      campaigns.create(
        {
          ...draft,
          kind: 'MARKETING',
          slug,
          channel: 'email',
          endsTehran: formatTehranDate(laterEnd),
          marketing: { destinationPath, ...links },
        },
        owner.id,
      );
    const combined = await marketing('mcr-t17-both', {
      relatedFestivalId: id,
      relatedSalesCampaignId: sale.id,
    });
    const viaSale = await marketing('mcr-t17-via-sale', { relatedSalesCampaignId: sale.id });
    const manual = await marketing('mcr-t17-manual', { relatedFestivalId: id });
    const invalid = await marketing(
      'mcr-t17-invalid',
      { relatedFestivalId: id },
      `/products/${product.slug}`,
    );
    const independent = await marketing('mcr-t17-independent', {});
    const untouchedDraft = await marketing('mcr-t17-draft', { relatedFestivalId: id });
    for (const activity of [combined, viaSale, manual, invalid, independent]) {
      await move(activity.id, 'APPROVE');
      await move(activity.id, 'PUBLISH_NOW');
    }
    await move(manual.id, 'PAUSE');
    await move(id, 'APPROVE');
    await move(id, 'PUBLISH_NOW');
    await move(reserved, 'APPROVE');
    const requestId = randomUUID();
    const pause = {
      action: 'PAUSE',
      requestId,
      expectedRevision: (await campaigns.detail(id, 1)).revision,
    } as const;
    const results = await Promise.all([
      campaigns.transition(id, pause, owner.id),
      campaigns.transition(id, pause, owner.id),
    ]);
    expect(results[0].revision).toBe(results[1].revision);
    for (const activity of [combined, viaSale, invalid]) {
      const detail = await campaigns.detail(activity.id, 1);
      expect(detail.status).toBe('PAUSED');
      expect(detail.history.filter(({ action }) => action === 'FESTIVAL_PAUSE')).toHaveLength(1);
      expect(detail.history[0].snapshot).toMatchObject({
        festivalId: id,
        festivalRevision: results[0].revision,
        previousStatus: 'ACTIVE',
      });
    }
    await expect(move(combined.id, 'RESUME')).rejects.toThrow('linked festival is paused');
    await expect(move(id, 'EXTEND', formatTehranDate(laterEnd))).rejects.toThrow('same period');
    await expect(move(id, 'EXTEND', formatTehranDate(end))).rejects.toThrow('later than');
    const extension = {
      action: 'EXTEND',
      endsTehran: formatTehranDate(pausedExtensionEnd),
      requestId: randomUUID(),
      expectedRevision: results[0].revision,
    } as const;
    await expect(campaigns.transition(id, extension, owner.id)).resolves.toMatchObject({
      status: 'PAUSED',
      endsAt: pausedExtensionEnd.toISOString(),
    });
    await expect(campaigns.transition(id, extension, owner.id)).resolves.toMatchObject({
      endsAt: pausedExtensionEnd.toISOString(),
    });
    await expect(
      campaigns.transition(id, { ...extension, endsTehran: formatTehranDate(laterEnd) }, owner.id),
    ).rejects.toThrow('already used');
    await db.product.update({ where: { id: product.id }, data: { slug: 'mcr-t17-ring-renamed' } });
    await move(id, 'RESUME');
    await campaigns.advance();
    for (const activity of [combined, viaSale, independent]) {
      await expect(campaigns.detail(activity.id, 1)).resolves.toMatchObject({
        status: 'ACTIVE',
        endsAt: laterEnd.toISOString(),
      });
    }
    for (const activity of [manual, invalid]) {
      await expect(campaigns.detail(activity.id, 1)).resolves.toMatchObject({ status: 'PAUSED' });
    }
    const published = await landings.publicLanding('mcr-t17-festival', 1);
    await db.campaignLanding.update({
      where: { campaignId: id },
      data: { title: 'متن منتشرنشده' },
    });
    const extended = await move(id, 'EXTEND', formatTehranDate(newEnd));
    expect(extended).toMatchObject({ status: 'ACTIVE', endsAt: newEnd.toISOString() });
    await expect(
      landings.publicLanding('mcr-t17-festival', 1, pausedExtensionEnd),
    ).resolves.toMatchObject({
      active: true,
      title: published.title,
      publicationVersion: extended.revision,
    });
    await expect(move(reserved, 'PUBLISH_NOW')).rejects.toThrow('start time has not arrived');
    const check = await Promise.all([campaigns.advance(newEnd), campaigns.advance(newEnd)]);
    expect(check.reduce((a, b) => a + b, 0)).toBe(1);
    for (const activity of [combined, viaSale, manual, invalid]) {
      const detail = await campaigns.detail(activity.id, 1);
      expect(detail.status).toBe('ENDED');
      expect(detail.history.filter(({ action }) => action === 'FESTIVAL_END')).toHaveLength(1);
    }
    await expect(campaigns.detail(independent.id, 1)).resolves.toMatchObject({ status: 'ACTIVE' });
    await expect(move(untouchedDraft.id, 'APPROVE')).rejects.toThrow('linked festival has ended');
    await expect(move(id, 'EXTEND', formatTehranDate(laterEnd))).rejects.toThrow('before its end');
  } finally {
    await close();
  }
});
