import { BadRequestException } from '@nestjs/common';
import type { PrismaService } from '../../infrastructure/database/prisma.service';
import type { CatalogService } from '../catalog/catalog.service';
import type { PublicMediaUrlService } from '../catalog/public-media-url.service';
import { GiftFinderSettingsService } from './gift-finder-settings.service';

const recipientVersion = {
  attributeCode: 'gift-recipient',
  isActive: true,
  kind: 'MULTI_SELECT',
  options: [
    { code: 'mother', label: 'مادر' },
    { code: 'father', label: 'پدر' },
  ],
};

function setup(settings: unknown = null) {
  const searchGiftFinder = jest.fn();
  const prisma = {
    siteSettings: { findUnique: jest.fn().mockResolvedValue(settings) },
    catalogAttributeDefinition: {
      findMany: jest.fn().mockResolvedValue([{ versions: [recipientVersion] }]),
    },
    category: { findMany: jest.fn().mockResolvedValue([]) },
    media: { findMany: jest.fn().mockResolvedValue([]) },
    $transaction: jest.fn(),
  };
  return {
    service: new GiftFinderSettingsService(
      prisma as unknown as PrismaService,
      {} as PublicMediaUrlService,
      { searchGiftFinder } as unknown as CatalogService,
    ),
    prisma,
    searchGiftFinder,
  };
}

it('bounds concurrent recommendation requests and releases capacity after a failure', async () => {
  const { service, searchGiftFinder } = setup();
  const pending = Promise.withResolvers<never>();
  searchGiftFinder.mockReturnValue(pending.promise);
  const admitted = Array.from({ length: 3 }, () => service.recommend({}));
  const settled = Promise.allSettled(admitted);
  await expect(service.recommend({})).rejects.toMatchObject({ status: 429 });
  pending.reject(new Error('Query failed.'));
  expect((await settled).map(({ status }) => status)).toEqual(['rejected', 'rejected', 'rejected']);
  searchGiftFinder.mockResolvedValue({ items: [] });
  await expect(service.recommend({})).resolves.toEqual({ items: [] });
});

it('rejects recommendation requests when the finder is disabled', async () => {
  const { service, searchGiftFinder } = setup({
    giftFinderRevision: 1,
    giftFinderConfiguration: { enabled: false, budgetBands: [], options: [], priorities: [] },
  });
  await expect(service.recommend({})).rejects.toMatchObject({ status: 404 });
  expect(searchGiftFinder).not.toHaveBeenCalled();
});

it('publishes active registry options without using product counts', async () => {
  const { service } = setup({
    giftFinderRevision: 1,
    giftFinderConfiguration: {
      enabled: true,
      budgetBands: [],
      options: [{ group: 'recipient', value: 'recipient:father', enabled: false }],
      priorities: [],
    },
  });
  const result = await service.getPublic();
  expect(result.options.recipient).toEqual([
    expect.objectContaining({ value: 'recipient:mother', label: 'مادر' }),
  ]);
});

it('publishes only current, enabled presets with available choices, in configured order', async () => {
  const preset = {
    title: 'هدیه برای مادر',
    enabled: true,
    order: 2,
    recipient: 'recipient:mother',
  };
  const { service } = setup({
    giftFinderRevision: 1,
    giftFinderConfiguration: {
      enabled: true,
      budgetBands: [],
      priorities: [],
      options: [{ group: 'recipient', value: 'recipient:father', enabled: false }],
      presets: [
        { ...preset, slug: 'mother' },
        { ...preset, slug: 'budget', order: 1, maxToman: 700_000 },
        { ...preset, slug: 'father', recipient: 'recipient:father' },
        { ...preset, slug: 'hidden', enabled: false },
        {
          ...preset,
          slug: 'future',
          startsAt: '2999-01-01T00:00:00Z',
          endsAt: '2999-02-01T00:00:00Z',
        },
      ],
    },
  });
  const result = await service.getPublic();
  expect(result).toHaveProperty('presets', [
    { slug: 'budget', title: 'هدیه برای مادر', recipient: 'recipient:mother', maxToman: 700_000 },
    { slug: 'mother', title: 'هدیه برای مادر', recipient: 'recipient:mother' },
  ]);
});

it('keeps registry order unless an option is explicitly reordered', async () => {
  const configuration = {
    enabled: true,
    budgetBands: [],
    priorities: [],
    options: [{ group: 'recipient', value: 'recipient:father', enabled: true }],
  };
  const { service, prisma } = setup({
    giftFinderConfiguration: configuration,
    giftFinderRevision: 1,
  });
  expect((await service.getPublic()).options.recipient.map(({ value }) => value)).toEqual([
    'recipient:mother',
    'recipient:father',
  ]);
  prisma.siteSettings.findUnique.mockResolvedValue({
    giftFinderConfiguration: {
      ...configuration,
      options: [{ ...configuration.options[0], order: 0 }],
    },
    giftFinderRevision: 2,
  });
  expect((await service.getPublic()).options.recipient.map(({ value }) => value)).toEqual([
    'recipient:father',
    'recipient:mother',
  ]);
});

it('retains a dormant style restriction in the admin round trip', async () => {
  const options = [
    {
      group: 'style',
      value: 'minimal',
      enabled: true,
      categoryIds: ['12000000-0000-4000-8000-000000000001'],
    },
  ];
  const { service, prisma } = setup({
    giftFinderRevision: 1,
    giftFinderConfiguration: { enabled: true, options, budgetBands: [], priorities: [] },
  });
  prisma.catalogAttributeDefinition.findMany.mockResolvedValue([
    {
      versions: [
        {
          ...recipientVersion,
          attributeCode: 'gift-style',
          options: [{ code: 'minimal', label: 'مینیمال' }],
        },
      ],
    },
  ]);
  expect((await service.getAdmin()).configuration.options).toEqual(options);
  expect((await service.getPublic()).options.style).toEqual([]);
});

it('rejects overlapping active budget bands before opening a transaction', async () => {
  const { service, prisma } = setup();
  await expect(
    service.save(
      {
        expectedRevision: 0,
        enabled: true,
        budgetBands: [
          { label: 'یک', minToman: 1, maxToman: 100, enabled: true },
          { label: 'دو', minToman: 100, maxToman: 200, enabled: true },
        ],
        options: [],
        priorities: [],
      },
      'actor',
    ),
  ).rejects.toBeInstanceOf(BadRequestException);
  expect(prisma.$transaction).not.toHaveBeenCalled();
});
