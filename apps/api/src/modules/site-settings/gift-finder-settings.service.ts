import {
  BadRequestException,
  ConflictException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import { readCurrentCatalogAttributeDefinitions } from '../catalog/catalog-attributes.service';
import { CatalogService } from '../catalog/catalog.service';
import type { GiftFinderRecommendationsQueryDto } from '../catalog/dto/gift-finder-recommendations.dto';
import { PublicMediaUrlService } from '../catalog/public-media-url.service';
import {
  GiftOptionGroup,
  GiftRecipientAttribute,
  type AdminGiftFinderSettingsDto,
  type GiftFinderConfigurationDto,
  type GiftOccasionPriorityDto,
  type GiftOptionDto,
  type GiftOptionGroupsDto,
  type GiftOptionSettingDto,
  type GiftPresetDto,
  type PublicGiftPresetDto,
  type PublicGiftFinderSettingsDto,
  type UpdateGiftFinderSettingsDto,
} from './dto/gift-finder-settings.dto';

const settingsId = 'site';
const defaultConfiguration: GiftFinderConfigurationDto = {
  enabled: true,
  budgetBands: [
    { label: 'کمتر از ۳ میلیون تومان', minToman: 1, maxToman: 2_999_999, enabled: true },
    {
      label: '۳ تا کمتر از ۵ میلیون تومان',
      minToman: 3_000_000,
      maxToman: 4_999_999,
      enabled: true,
    },
    {
      label: '۵ تا کمتر از ۱۰ میلیون تومان',
      minToman: 5_000_000,
      maxToman: 9_999_999,
      enabled: true,
    },
    {
      label: '۱۰ تا کمتر از ۲۰ میلیون تومان',
      minToman: 10_000_000,
      maxToman: 19_999_999,
      enabled: true,
    },
    { label: '۲۰ میلیون تومان و بیشتر', minToman: 20_000_000, maxToman: null, enabled: true },
  ],
  options: [],
  priorities: [],
};
const groups = Object.values(GiftOptionGroup);
const categoriesQuery = {
  where: { isActive: true, deletedAt: null },
  select: { id: true, slug: true, name: true, sortOrder: true },
  orderBy: [{ sortOrder: 'asc' }, { slug: 'asc' }],
} satisfies Prisma.CategoryFindManyArgs;
const optionKey = ({ group, value }: Pick<GiftOptionSettingDto, 'group' | 'value'>) =>
  group + ':' + value;
const optionReference = (group: GiftOptionGroup, option: GiftOptionDto) =>
  group === GiftOptionGroup.CATEGORY ? option.categoryId : option.value;
const priorityKey = ({
  occasion,
  recipient,
  startsAt,
  endsAt,
  priority,
}: GiftOccasionPriorityDto) => JSON.stringify([occasion, recipient, startsAt, endsAt, priority]);

function configurationOf(value: Prisma.JsonValue | null | undefined): GiftFinderConfigurationDto {
  return (value as unknown as GiftFinderConfigurationDto | null) ?? defaultConfiguration;
}

function validSchedule({ startsAt, endsAt }: Pick<GiftPresetDto, 'startsAt' | 'endsAt'>) {
  return (
    (!startsAt && !endsAt) ||
    Boolean(
      startsAt &&
      endsAt &&
      /T.*(?:Z|[+-]\d\d:\d\d)$/.test(startsAt) &&
      /T.*(?:Z|[+-]\d\d:\d\d)$/.test(endsAt) &&
      Date.parse(startsAt) < Date.parse(endsAt),
    )
  );
}

function currentSchedule(
  { startsAt, endsAt }: Pick<GiftPresetDto, 'startsAt' | 'endsAt'>,
  now: number,
) {
  return (
    !startsAt || (endsAt !== undefined && Date.parse(startsAt) <= now && now < Date.parse(endsAt))
  );
}

function validPresetChoices(preset: GiftPresetDto, options: GiftOptionGroupsDto) {
  const { recipient, occasion, category, style } = preset;
  const selectedCategory = options.category.find(({ value }) => value === category);
  return (
    (!recipient || options.recipient.some(({ value }) => value === recipient)) &&
    (!occasion || options.occasion.some(({ value }) => value === occasion)) &&
    (!category || Boolean(selectedCategory)) &&
    (!style ||
      options.style.some(
        ({ value, categoryIds }) =>
          value === style &&
          (!selectedCategory ||
            !categoryIds?.length ||
            Boolean(
              selectedCategory.categoryId && categoryIds.includes(selectedCategory.categoryId),
            )),
      ))
  );
}

function configuredPresets(
  configuration: GiftFinderConfigurationDto,
  options: GiftOptionGroupsDto,
) {
  if (configuration.presets) return configuration.presets;
  const firstBand = configuration.budgetBands
    .filter(({ enabled, maxToman }) => enabled && maxToman != null)
    .sort((a, b) => a.minToman - b.minToman)[0];
  const examples: GiftPresetDto[] = [
    {
      slug: 'mother',
      title: 'هدیه برای مادر',
      enabled: true,
      order: 0,
      recipient: 'recipient:mother',
    },
    {
      slug: 'partner',
      title: 'هدیه برای همسر یا پارتنر',
      enabled: true,
      order: 1,
      recipient: 'recipient:partner',
    },
    { slug: 'birthday', title: 'هدیهٔ تولد', enabled: true, order: 2, occasion: 'birthday' },
  ];
  if (firstBand?.maxToman != null) {
    examples.push({
      slug: 'economical',
      title: 'هدیهٔ اقتصادی',
      enabled: true,
      order: 3,
      minToman: firstBand.minToman,
      maxToman: firstBand.maxToman,
    });
  }
  return examples.filter((preset) => validPresetChoices(preset, options));
}

type GiftReader = Pick<
  Prisma.TransactionClient,
  'siteSettings' | 'catalogAttributeDefinition' | 'category' | 'media'
>;

function validateConfiguration(configuration: GiftFinderConfigurationDto) {
  const active = configuration.budgetBands
    .filter(({ enabled }) => enabled)
    .sort((left, right) => left.minToman - right.minToman);
  if (
    configuration.budgetBands.some(
      ({ minToman, maxToman }) => maxToman != null && minToman > maxToman,
    ) ||
    active.slice(1).some((band, index) => (active[index].maxToman ?? Infinity) >= band.minToman)
  ) {
    throw new BadRequestException(
      'Budget ranges must be valid and active ranges must not overlap.',
    );
  }
  if (
    new Set(configuration.options.map(optionKey)).size !== configuration.options.length ||
    configuration.options.some(
      ({ group, categoryIds }) => group !== GiftOptionGroup.STYLE && categoryIds?.length,
    )
  ) {
    throw new BadRequestException('Invalid or repeated gift option settings.');
  }
  if (configuration.priorities.some((priority) => !validSchedule(priority))) {
    throw new BadRequestException(
      'A calendar priority requires a valid start and end with timezone.',
    );
  }
  const presets = configuration.presets ?? [];
  if (
    new Set(presets.map(({ slug }) => slug)).size !== presets.length ||
    presets.some(
      (preset) =>
        !validSchedule(preset) ||
        !(
          preset.recipient ||
          preset.occasion ||
          preset.category ||
          preset.style ||
          preset.maxToman
        ) ||
        (preset.minToman != null && (preset.maxToman == null || preset.minToman > preset.maxToman)),
    )
  ) {
    throw new BadRequestException(
      'Gift presets require unique slugs, valid dates and at least one valid choice.',
    );
  }
}

@Injectable()
export class GiftFinderSettingsService {
  private inFlightRecommendations = 0;

  constructor(
    private readonly prisma: PrismaService,
    private readonly mediaUrls: PublicMediaUrlService,
    private readonly catalog: CatalogService,
  ) {}

  private async available(reader: GiftReader) {
    const [definitions, categories] = await Promise.all([
      readCurrentCatalogAttributeDefinitions(reader),
      reader.category.findMany(categoriesQuery),
    ]);
    const active = new Map(
      definitions
        .filter(({ isActive, kind }) => isActive && (kind === 'SELECT' || kind === 'MULTI_SELECT'))
        .map(({ code, options }) => [
          code,
          options.map(({ code: value, label }) => ({ value, label })),
        ]),
    );
    const availableOptions: GiftOptionGroupsDto = {
      recipient: [
        ...(active.get(GiftRecipientAttribute.CURRENT) ?? []).map(({ value, label }) => ({
          value: 'recipient:' + value,
          label,
        })),
        ...(active.get(GiftRecipientAttribute.LEGACY) ?? []),
      ],
      occasion: active.get('gift-occasion') ?? [],
      style: active.get('gift-style') ?? [],
      category: categories.map(({ slug, name, id }) => ({
        value: slug,
        label: name,
        categoryId: id,
      })),
    };
    return { availableOptions };
  }

  private async read() {
    const [row, available] = await Promise.all([
      this.prisma.siteSettings.findUnique({
        where: { id: settingsId },
        select: { giftFinderConfiguration: true, giftFinderRevision: true },
      }),
      this.available(this.prisma),
    ]);
    return {
      ...available,
      configuration: configurationOf(row?.giftFinderConfiguration),
      revision: row?.giftFinderRevision ?? 0,
    };
  }

  async getAdmin(): Promise<AdminGiftFinderSettingsDto> {
    const { configuration, revision, availableOptions } = await this.read();
    const presets = configuredPresets(configuration, availableOptions);
    const [options, presetMedia] = await Promise.all([
      this.projectOptions(configuration, availableOptions, { includeDisabled: true }),
      this.presetImages(presets),
    ]);
    return {
      configuration: { ...configuration, presets },
      revision,
      availableOptions: options,
      presetMedia,
    };
  }

  private async presetImages(presets: readonly GiftPresetDto[]) {
    const ids = [...new Set(presets.flatMap(({ mediaId }) => (mediaId ? [mediaId] : [])))];
    if (!ids.length) return [];
    const images = await this.prisma.media.findMany({
      where: { id: { in: ids }, deletedAt: null, mimeType: { startsWith: 'image/' } },
      select: { id: true, storageKey: true, altText: true, mimeType: true },
    });
    return images.map(({ storageKey, ...image }) => ({
      ...image,
      url: this.mediaUrls.resolve(storageKey),
    }));
  }

  private async projectOptions(
    configuration: GiftFinderConfigurationDto,
    availableOptions: GiftOptionGroupsDto,
    { includeDisabled = false, includeImages = true } = {},
  ) {
    const settings = new Map(configuration.options.map((option) => [optionKey(option), option]));
    const ids = [
      ...new Set(
        configuration.options.flatMap(({ enabled, mediaId }) =>
          (enabled || includeDisabled) && mediaId ? [mediaId] : [],
        ),
      ),
    ];
    const images =
      includeImages && ids.length
        ? await this.prisma.media.findMany({
            where: { id: { in: ids }, deletedAt: null },
            select: { id: true, storageKey: true, altText: true, mimeType: true },
          })
        : [];
    const imagesById = new Map(images.map((image) => [image.id, image]));
    const activeIds = new Set(
      availableOptions.category
        .filter((option) => settings.get('category:' + option.categoryId)?.enabled !== false)
        .map(({ categoryId }) => categoryId),
    );
    const options = { ...availableOptions };
    for (const group of groups) {
      options[group] = availableOptions[group]
        .map((option) => ({
          option,
          setting: settings.get(group + ':' + optionReference(group, option)),
        }))
        .filter(({ setting }) => includeDisabled || setting?.enabled !== false)
        .sort((a, b) => (a.setting?.order ?? Infinity) - (b.setting?.order ?? Infinity))
        .flatMap(({ option, setting }) => {
          const image = setting?.mediaId ? imagesById.get(setting.mediaId) : undefined;
          const categoryIds = includeDisabled
            ? setting?.categoryIds
            : setting?.categoryIds?.filter((id) => activeIds.has(id));
          if (!includeDisabled && setting?.categoryIds?.length && !categoryIds?.length) return [];
          return [
            {
              ...option,
              categoryIds,
              ...(image
                ? {
                    mediaUrl: this.mediaUrls.resolve(image.storageKey) ?? undefined,
                    mediaAlt: image.altText ?? undefined,
                    mediaMimeType: image.mimeType,
                  }
                : {}),
            },
          ];
        });
    }
    return options;
  }

  async getPublic(includePresets = true): Promise<PublicGiftFinderSettingsDto> {
    const { configuration, availableOptions } = await this.read();
    const options = await this.projectOptions(configuration, availableOptions);
    const now = Date.now();
    return {
      enabled: configuration.enabled,
      options,
      budgetBands: configuration.budgetBands.filter(({ enabled }) => enabled),
      priorities: configuration.priorities.filter(
        ({ startsAt, endsAt, occasion, recipient }) =>
          currentSchedule({ startsAt, endsAt }, now) &&
          options.occasion.some(({ value }) => value === occasion) &&
          (!recipient || options.recipient.some(({ value }) => value === recipient)),
      ),
      presets:
        includePresets && configuration.enabled
          ? await this.projectPresets(configuration, availableOptions, options, now)
          : [],
    };
  }

  async getHomepagePresets(value?: Prisma.JsonValue) {
    const configuration = configurationOf(value);
    if (!configuration.enabled || configuration.presets?.every(({ enabled }) => !enabled))
      return [];
    const { availableOptions } = await this.available(this.prisma);
    const options = await this.projectOptions(configuration, availableOptions, {
      includeImages: false,
    });
    const presets = await this.projectPresets(configuration, availableOptions, options, Date.now());
    return presets.map(({ slug, title, media }) => ({ slug, title, media }));
  }

  private async projectPresets(
    configuration: GiftFinderConfigurationDto,
    availableOptions: GiftOptionGroupsDto,
    options: GiftOptionGroupsDto,
    now: number,
  ): Promise<PublicGiftPresetDto[]> {
    const presets = configuredPresets(configuration, availableOptions)
      .filter(
        (preset) =>
          preset.enabled && currentSchedule(preset, now) && validPresetChoices(preset, options),
      )
      .sort((a, b) => a.order - b.order || a.slug.localeCompare(b.slug));
    const images = new Map((await this.presetImages(presets)).map((image) => [image.id, image]));
    return presets.map(
      ({
        slug,
        title,
        recipient,
        occasion,
        category,
        style,
        minToman,
        maxToman,
        mediaId,
      }): PublicGiftPresetDto => ({
        slug,
        title,
        recipient,
        occasion,
        category,
        style,
        minToman,
        maxToman,
        ...(mediaId && images.has(mediaId) ? { media: images.get(mediaId) } : {}),
      }),
    );
  }

  async recommend(query: GiftFinderRecommendationsQueryDto) {
    const { recipient, occasion, categories = [], styles = [], minBudget, budget } = query;
    if (minBudget !== undefined && budget !== undefined && minBudget > budget) {
      throw new BadRequestException('Minimum gift budget must not exceed the maximum.');
    }
    if (this.inFlightRecommendations >= 3) {
      throw new HttpException(
        'Gift finder recommendations are busy.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    this.inFlightRecommendations++;
    try {
      const { enabled, options } = await this.getPublic(false);
      if (!enabled) throw new NotFoundException('Gift finder is disabled.');
      const categoryIds = options.category.flatMap(({ value, categoryId }) =>
        categoryId && categories.includes(value) ? [categoryId] : [],
      );
      const validStyles = styles.every((style) =>
        options.style.some(
          ({ value, categoryIds: scope }) =>
            value === style &&
            (!categoryIds.length || !scope?.length || scope.some((id) => categoryIds.includes(id))),
        ),
      );
      if (
        (recipient && !options.recipient.some(({ value }) => value === recipient)) ||
        (occasion && !options.occasion.some(({ value }) => value === occasion)) ||
        categoryIds.length !== categories.length ||
        !validStyles
      ) {
        throw new BadRequestException('A selected gift finder option is unavailable.');
      }
      return await this.catalog.searchGiftFinder({
        recipient,
        occasion,
        categoryIds,
        styles,
        minBudget,
        budget,
        page: query.page,
        sort: query.sort,
      });
    } finally {
      this.inFlightRecommendations--;
    }
  }

  async save(
    dto: UpdateGiftFinderSettingsDto,
    actorUserId: string,
  ): Promise<AdminGiftFinderSettingsDto> {
    const { expectedRevision, presets, ...values } = dto;
    const configuration = {
      ...values,
      options: values.options.map((option) => ({
        ...option,
        value:
          option.group === GiftOptionGroup.CATEGORY ? option.value.toLowerCase() : option.value,
        mediaId: option.mediaId?.toLowerCase() ?? option.mediaId,
        categoryIds: option.categoryIds?.map((id) => id.toLowerCase()),
      })),
      budgetBands: values.budgetBands.map((band) => ({
        ...band,
        label: band.label.trim(),
        maxToman: band.maxToman ?? null,
      })),
      presets: presets?.map((preset): GiftPresetDto => ({
        ...preset,
        title: preset.title.trim(),
        mediaId: preset.mediaId?.toLowerCase() ?? preset.mediaId,
        recipient: preset.recipient ?? undefined,
        occasion: preset.occasion ?? undefined,
        category: preset.category ?? undefined,
        style: preset.style ?? undefined,
        minToman: preset.minToman ?? undefined,
        maxToman: preset.maxToman ?? undefined,
        startsAt: preset.startsAt ?? undefined,
        endsAt: preset.endsAt ?? undefined,
      })),
    };
    validateConfiguration(configuration);
    await this.prisma.$transaction(async (tx) => {
      const { availableOptions } = await this.available(tx);
      const stored = await tx.siteSettings.findUnique({
        where: { id: settingsId },
        select: { giftFinderConfiguration: true, giftFinderRevision: true },
      });
      if ((stored?.giftFinderRevision ?? 0) !== expectedRevision) {
        throw new ConflictException('Gift finder settings have changed. Reload before saving.');
      }
      const previous = configurationOf(stored?.giftFinderConfiguration);
      const savedPresets = configuredPresets(previous, availableOptions);
      configuration.presets ??= savedPresets;
      const previousPresets = new Map(savedPresets.map((preset) => [preset.slug, preset]));
      const publishableOptions = await this.projectOptions(configuration, availableOptions, {
        includeImages: false,
      });
      const previousOptions = new Map(
        previous.options.map((option) => [optionKey(option), option]),
      );
      const previousPriorities = new Set(previous.priorities.map(priorityKey));
      const has = (group: GiftOptionGroup, value: string) =>
        availableOptions[group].some((option) => optionReference(group, option) === value);
      const categoryIds = new Set(availableOptions.category.map((option) => option.categoryId));
      if (
        configuration.options.some((option) => {
          const old = previousOptions.get(optionKey(option));
          return (
            (!old && !has(option.group, option.value)) ||
            option.categoryIds?.some(
              (id) => !categoryIds.has(id) && !old?.categoryIds?.includes(id),
            )
          );
        }) ||
        configuration.priorities.some(
          (rule) =>
            !previousPriorities.has(priorityKey(rule)) &&
            (!has(GiftOptionGroup.OCCASION, rule.occasion) ||
              (rule.recipient && !has(GiftOptionGroup.RECIPIENT, rule.recipient))),
        ) ||
        configuration.presets.some((preset) => {
          const previous = previousPresets.get(preset.slug);
          const choicesChanged =
            !previous ||
            (['recipient', 'occasion', 'category', 'style'] as const).some(
              (key) => previous[key] !== preset[key],
            );
          return (
            (choicesChanged && !validPresetChoices(preset, availableOptions)) ||
            (preset.enabled &&
              (choicesChanged || !previous?.enabled) &&
              !validPresetChoices(preset, publishableOptions))
          );
        })
      ) {
        throw new BadRequestException('One or more gift option references are unavailable.');
      }
      const mediaIds = [
        ...new Set([
          ...configuration.options.flatMap((option) =>
            option.mediaId && option.mediaId !== previousOptions.get(optionKey(option))?.mediaId
              ? [option.mediaId]
              : [],
          ),
          ...configuration.presets.flatMap(({ slug, mediaId }) =>
            mediaId && mediaId !== previousPresets.get(slug)?.mediaId ? [mediaId] : [],
          ),
        ]),
      ];
      if (mediaIds.length) {
        // Share row locks with orphan cleanup until the JSON reference is saved.
        const images = await tx.$queryRaw<{ id: string }[]>(Prisma.sql`
          SELECT id FROM "media"
          WHERE id IN (${Prisma.join(mediaIds.map((id) => Prisma.sql`${id}::uuid`))})
            AND "deletedAt" IS NULL AND "mimeType" IN ('image/jpeg', 'image/png', 'image/webp', 'image/avif')
          ORDER BY id FOR UPDATE
        `);
        if (images.length !== mediaIds.length) {
          throw new BadRequestException('One or more gift option images are unavailable.');
        }
      }
      await tx.siteSettings.upsert({
        where: { id: settingsId },
        create: { id: settingsId },
        update: {},
      });
      const result = await tx.siteSettings.updateMany({
        where: { id: settingsId, giftFinderRevision: expectedRevision },
        data: {
          giftFinderConfiguration: JSON.parse(
            JSON.stringify(configuration),
          ) as Prisma.InputJsonValue,
          giftFinderRevision: { increment: 1 },
          updatedByUserId: actorUserId,
        },
      });
      if (result.count !== 1)
        throw new ConflictException('Gift finder settings have changed. Reload before saving.');
    });
    return this.getAdmin();
  }
}
