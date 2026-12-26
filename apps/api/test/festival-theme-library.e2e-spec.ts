import { ConflictException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import { CampaignLandingsService } from '../src/modules/campaigns/campaign-landings.service';
import type {
  FestivalDesignDto,
  FestivalThemeDto,
} from '../src/modules/campaigns/dto/festival-design.dto';
import { FestivalDesignService } from '../src/modules/campaigns/festival-design.service';
import { FestivalThemeLibraryService } from '../src/modules/campaigns/festival-theme-library.service';
import { CatalogService } from '../src/modules/catalog/catalog.service';
import { PublicMediaUrlService } from '../src/modules/catalog/public-media-url.service';
import { createIsolatedTestDatabase } from './support/isolated-test-database';

it('versions and archives themes while leaving two festival design snapshots independent', async () => {
  const config = new ConfigService();
  const { db, close } = await createIsolatedTestDatabase();
  const media = new PublicMediaUrlService(config);
  const library = new FestivalThemeLibraryService(db);
  const catalog = new CatalogService(db, media);
  const design = new FestivalDesignService(db, catalog, media);
  const landings = new CampaignLandingsService(db, catalog, media, design);
  const key = `theme-${randomUUID()}`;
  const phone = '+982100005288';
  const theme: FestivalThemeDto = {
    background: '#18121e',
    surface: '#222230',
    foreground: '#fefefe',
    accent: '#ecacd5',
    decoration: 'LINES',
    motion: 'STILL',
  };
  const next: FestivalThemeDto = {
    ...theme,
    accent: '#d9a943',
    card: { discount: '#f2acda', density: 'COMPACT' },
  };
  try {
    const owner = await db.user.create({ data: { phone } });
    const unsafe = { ...theme, card: { price: theme.surface } };
    await expect(library.save({ name: `${key}-unsafe`, theme: unsafe }, owner.id)).rejects.toThrow(
      'readable text',
    );
    await expect(
      db.festivalThemeTemplate.count({ where: { name: `${key}-unsafe` } }),
    ).resolves.toBe(0);
    const { presets } = await library.list({});
    expect(presets.map(({ name }) => name)).toEqual(['بلک فرایدی', 'یلدا', 'نوروز', 'مناسبت ویژه']);
    const deleteTheme = (row: { name: string; version: number; updatedAt: string }) =>
      library.delete({
        name: row.name,
        expectedVersion: row.version,
        expectedUpdatedAt: row.updatedAt,
      });
    await expect(library.archive({ name: 'یلدا', expectedVersion: 1 })).rejects.toThrow('built-in');
    await expect(
      deleteTheme({
        name: 'نوروز',
        version: 1,
        updatedAt: new Date().toISOString(),
      }),
    ).rejects.toThrow('built-in');
    await expect(library.save({ name: 'بلک فرایدی', theme }, owner.id)).rejects.toThrow('built-in');
    await expect(
      library.save({ name: key, description: 'نسخهٔ پایه', theme }, owner.id),
    ).resolves.toMatchObject({ version: 1 });
    await expect(library.save({ name: key, theme }, owner.id)).rejects.toThrow('already in use');
    await expect(library.list({ q: `${key}%` })).resolves.toMatchObject({ items: [] });
    await expect(
      library.save(
        { name: `${key}-invalid`, theme, description: 'invalid\0description' },
        owner.id,
      ),
    ).rejects.toThrow('valid festival theme description');

    const createFestival = async (suffix: string) => {
      const slug = `${key}-${suffix}`;
      await db.campaignLinkIdentity.create({ data: { id: slug, campaign: slug } });
      return db.campaign.create({
        data: {
          slug,
          name: slug,
          goal: 'فروش',
          message: 'جشنواره',
          channel: 'festival',
          ownerId: owner.id,
          trackingId: slug,
          kind: 'FESTIVAL',
          allProducts: true,
          startsAt: new Date(),
          endsAt: new Date(Date.now() + 86_400_000),
          budgetToman: 0,
          landing: {
            create: {
              slug,
              seoMode: 'TEMPORARY',
              title: slug,
              story: 'معرفی جشنواره',
              collectionMode: 'FILTERED',
              filters: {},
            },
          },
        },
      });
    };
    const festivals = await Promise.all([createFestival('a'), createFestival('b')]);
    const picked: FestivalDesignDto = {
      schemaVersion: 1,
      theme,
      themeSource: { name: key, version: 1 },
      sections: [{ kind: 'PRODUCTS', enabled: true, title: 'محصولات', layout: 'GRID' }],
    };
    await expect(
      design.save(
        festivals[0].id,
        { ...picked, themeSource: { name: key, version: 99 }, expectedRevision: 1 },
        owner.id,
      ),
    ).rejects.toThrow('version');
    await expect(
      design.save(
        festivals[0].id,
        {
          ...picked,
          theme: unsafe,
          expectedRevision: 1,
          saveThemeAs: `${key}-unsafe-copy`,
        },
        owner.id,
      ),
    ).rejects.toThrow('readable text');
    await expect(design.editor(festivals[0].id)).resolves.toMatchObject({
      revision: 1,
      design: null,
    });
    await expect(
      db.festivalThemeTemplate.count({ where: { name: `${key}-unsafe-copy` } }),
    ).resolves.toBe(0);
    await Promise.all(
      festivals.map(({ id }) => design.save(id, { ...picked, expectedRevision: 1 }, owner.id)),
    );
    const active = await db.campaign.update({
      where: { id: festivals[1].id },
      data: { status: 'ACTIVE' },
    });
    await db.$transaction((tx) => landings.recordPublication(tx, active));

    const results = await Promise.allSettled([
      library.save({ name: key, theme: next, expectedVersion: 1 }, owner.id),
      library.save({ name: key, theme: next, expectedVersion: 1 }, owner.id),
    ]);
    expect(results.filter(({ status }) => status === 'fulfilled')).toHaveLength(1);
    expect(results.filter(({ status }) => status === 'rejected')).toHaveLength(1);
    await expect(library.history({ name: key })).resolves.toMatchObject({
      items: [
        { version: 2, theme: next },
        { version: 1, theme, description: 'نسخهٔ پایه' },
      ],
    });

    await expect(design.editor(festivals[0].id)).resolves.toMatchObject({ design: picked });
    await expect(design.editor(active.id)).resolves.toMatchObject({ design: picked });
    await expect(
      db.campaignLanding.findUnique({ where: { campaignId: active.id } }),
    ).resolves.toMatchObject({
      publication: { landing: { design: picked } },
    });
    await design.save(
      festivals[0].id,
      { ...picked, theme: next, themeSource: { name: key, version: 2 }, expectedRevision: 2 },
      owner.id,
    );
    await expect(design.editor(festivals[0].id)).resolves.toMatchObject({
      design: { theme: next, themeSource: { name: key, version: 2 } },
    });

    const localTheme: FestivalThemeDto = {
      ...theme,
      accent: '#abcdea',
      card: { action: '#abcdea', showDescription: false },
    };
    await design.save(
      festivals[0].id,
      { ...picked, theme: localTheme, saveThemeAs: `${key}-copy`, expectedRevision: 3 },
      owner.id,
    );
    const archived = await library.archive({ name: key, expectedVersion: 2 });
    await expect(deleteTheme(archived)).rejects.toThrow('in use');
    await expect(library.list({ q: key })).resolves.toMatchObject({
      items: [{ name: `${key}-copy`, version: 1, theme: localTheme }],
    });
    await expect(library.list({ q: key, status: 'archived' })).resolves.toMatchObject({
      items: [{ name: key, archivedAt: expect.any(String) }],
    });
    await expect(library.save({ name: key, theme, expectedVersion: 2 }, owner.id)).rejects.toThrow(
      ConflictException,
    );
    await expect(
      design.save(
        festivals[0].id,
        { ...picked, themeSource: { name: key, version: 2 }, expectedRevision: 4 },
        owner.id,
      ),
    ).rejects.toThrow('archived theme');
    await expect(
      design.save(festivals[0].id, { ...picked, theme: localTheme, expectedRevision: 4 }, owner.id),
    ).resolves.toMatchObject({ revision: 5 });
    await expect(design.editor(festivals[0].id)).resolves.toMatchObject({
      design: { theme: localTheme, themeSource: picked.themeSource },
    });
    await expect(design.editor(festivals[1].id)).resolves.toMatchObject({
      design: { theme, themeSource: picked.themeSource },
    });
    const historical = await library.save({ name: `${key}-historical`, theme }, owner.id);
    await design.save(
      festivals[0].id,
      {
        ...picked,
        themeSource: { name: historical.name, version: 1 },
        expectedRevision: 5,
      },
      owner.id,
    );
    await design.save(
      festivals[0].id,
      { schemaVersion: 1, theme, sections: picked.sections, expectedRevision: 6 },
      owner.id,
    );
    await expect(deleteTheme(historical)).rejects.toThrow('in use');

    const copy = (await library.history({ name: `${key}-copy` })).template;
    const updatedCopy = await library.save(
      { name: copy.name, expectedVersion: copy.version, theme: next },
      owner.id,
    );
    await expect(deleteTheme(copy)).rejects.toThrow('has changed');
    await expect(
      deleteTheme({ ...updatedCopy, updatedAt: '2025-01-01T00:00:00.000Z' }),
    ).rejects.toThrow('has changed');
    await expect(
      Promise.all([deleteTheme(updatedCopy), deleteTheme(updatedCopy)]),
    ).resolves.toEqual([{ name: copy.name }, { name: copy.name }]);
    await expect(library.history({ name: copy.name })).rejects.toThrow('not found');
    await expect(
      db.festivalThemeVersion.count({ where: { templateName: copy.name } }),
    ).resolves.toBe(0);

    const draft = await createFestival('race');
    const racingTheme = await library.save({ name: `${key}-race`, theme }, owner.id);
    const [selection, removal] = await Promise.allSettled([
      design.save(
        draft.id,
        {
          ...picked,
          themeSource: { name: racingTheme.name, version: 1 },
          expectedRevision: 1,
        },
        owner.id,
      ),
      deleteTheme(racingTheme),
    ]);
    expect([selection, removal].filter(({ status }) => status === 'fulfilled')).toHaveLength(1);
    if (selection.status === 'fulfilled') {
      expect(removal).toMatchObject({
        status: 'rejected',
        reason: { message: expect.stringContaining('in use') },
      });
    } else {
      expect(selection.reason).toMatchObject({
        message: expect.stringContaining('version was not found'),
      });
      await expect(design.editor(draft.id)).resolves.toMatchObject({ design: null });
    }

    await db.festivalThemeTemplate.create({ data: { name: `${key}-compat`, theme: { ...theme } } });
    await expect(library.history({ name: `${key}-compat` })).resolves.toMatchObject({
      items: [{ version: 1, theme }],
    });
  } finally {
    await close();
  }
}, 30_000);
