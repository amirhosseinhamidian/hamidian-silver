import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  Prisma,
  type Campaign,
  type CampaignLanding,
  type Media,
} from '../../generated/prisma/client';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import { CatalogService, type CampaignCollectionPricing } from '../catalog/catalog.service';
import { PublicMediaUrlService } from '../catalog/public-media-url.service';
import { readPercentageOverrides } from '../promotions/promotion-engine';
import { formatTehranDate } from './campaign-calendar';
import { festivalActivities } from './festival-activities';
import { readCampaignProducts } from './campaign-collection';
import { validateCampaignPlacementAppearance } from './campaign-placement-appearance';
import { checkFestivalTheme, festivalThemePresets } from './festival-theme';
import {
  festivalActionPath,
  festivalCountdownEnd,
  festivalSectionId as sectionId,
  festivalSectionWindow as sectionWindow,
  hasFestivalSectionContent,
  removeUnavailableSectionLinks,
  sectionProductCriteria,
  validateFestivalContent,
} from './festival-section-content';
import { checkFestivalPublication } from './festival-publication-checks';
import type { FestivalPublicationIssueDto } from './dto/campaign-publication.dto';
import { createFestivalTheme, requireFestivalThemeVersion } from './festival-theme-library.service';
import {
  festivalRepeatableSectionLimit,
  festivalSectionLimit,
  repeatableFestivalSections,
  type FestivalDesignDto,
  type FestivalDesignEditorDto,
  type FestivalArtworkDto,
  type FestivalPreviewDto,
  type FestivalSectionDto,
  type PublicFestivalArtworkDto,
  type PublicFestivalDesignDto,
  type PublicFestivalSectionDto,
  type SaveFestivalDesignDto,
} from './dto/festival-design.dto';

type CampaignProducts = Awaited<ReturnType<typeof readCampaignProducts>>;
type CampaignProduct = CampaignProducts['items'][number];
type PreviewLanding = Prisma.CampaignLandingGetPayload<{
  include: { campaign: { include: { media: true } } };
}>;
type PreviewPlacements = Pick<
  FestivalPreviewDto,
  | 'navigation'
  | 'announcement'
  | 'homepageSlide'
  | 'catalogBanner'
  | 'categoryBanner'
  | 'productBanner'
>;
const sectionProductLimit = 12;
const sectionScanSize = 96;
const repeatableSections = new Set<FestivalSectionDto['kind']>(repeatableFestivalSections);

function validateSectionStructure(sections: FestivalSectionDto[]) {
  if (sections.length > festivalSectionLimit)
    throw new BadRequestException('The festival design has too many sections.');
  const ids = new Set<string>();
  const counts = new Map<FestivalSectionDto['kind'], number>();
  for (const section of sections) {
    const id = sectionId(section);
    if (ids.has(id)) throw new BadRequestException('Festival section identifiers must be unique.');
    ids.add(id);
    const count = (counts.get(section.kind) ?? 0) + 1;
    if (count > (repeatableSections.has(section.kind) ? festivalRepeatableSectionLimit : 1))
      throw new BadRequestException('This festival section type has reached its instance limit.');
    counts.set(section.kind, count);
  }
}

function artworkIds({ mediaId, mobileMediaId, stillMediaId }: FestivalArtworkDto) {
  return [mediaId, mobileMediaId, stillMediaId].filter((id): id is string => Boolean(id));
}

export function readFestivalDesign(value: Prisma.JsonValue | undefined) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || value.schemaVersion !== 1)
    return null;
  const { theme, sections } = value;
  if (!theme || typeof theme !== 'object' || Array.isArray(theme) || !Array.isArray(sections))
    return null;
  if (
    typeof theme.foreground !== 'string' ||
    typeof theme.background !== 'string' ||
    typeof theme.surface !== 'string' ||
    (theme.gradient != null && typeof theme.gradient !== 'string') ||
    sections.some(
      (section) =>
        !section ||
        typeof section !== 'object' ||
        Array.isArray(section) ||
        typeof section.kind !== 'string' ||
        (section.id != null && typeof section.id !== 'string'),
    )
  )
    return null;
  const stored = value as unknown as FestivalDesignDto;
  return {
    ...stored,
    sections: stored.sections.map((section) => ({ ...section, id: sectionId(section) })),
  };
}

export function festivalDesignAssetIds(sections: FestivalSectionDto[]) {
  return [
    ...new Set(
      sections.flatMap(({ artwork, slides }) => [
        ...artworkIds(artwork ?? {}),
        ...(slides ?? []).flatMap(artworkIds),
      ]),
    ),
  ];
}

function normalizeDesign(input: FestivalDesignDto): FestivalDesignDto {
  return {
    schemaVersion: 1,
    theme: input.theme,
    ...(input.productFallbackPath ? { productFallbackPath: input.productFallbackPath } : {}),
    ...(input.themeSource ? { themeSource: input.themeSource } : {}),
    sections: input.sections.map(({ slides, entries, description, ...section }) => ({
      ...section,
      id: sectionId(section),
      ...(description?.trim() ? { description: description.trim() } : {}),
      ...(entries
        ? {
            entries: entries.map(({ actionPath, ...entry }) => {
              if (actionPath && section.kind !== 'OFFERS')
                throw new BadRequestException('Offer links belong to the offers section.');
              const path = actionPath ? festivalActionPath(actionPath) : undefined;
              return { ...entry, ...(path ? { actionPath: path } : {}) };
            }),
          }
        : {}),
      ...(slides
        ? {
            slides: slides.map(({ actionPath, actionLabel, ...slide }) => {
              if (Boolean(actionPath) !== Boolean(actionLabel))
                throw new BadRequestException('Supply both the slide action label and link.');
              const path = actionPath ? festivalActionPath(actionPath) : undefined;
              return {
                ...slide,
                ...(path && actionLabel ? { actionPath: path, actionLabel } : {}),
              };
            }),
          }
        : {}),
    })),
  };
}

async function validateSections(
  tx: Prisma.TransactionClient,
  campaign: Campaign,
  design: FestivalDesignDto,
  salesLandingEnabled: boolean,
) {
  validateSectionStructure(design.sections);
  const products = design.sections.find(({ kind }) => kind === 'PRODUCTS');
  if (
    products?.enabled
      ? Boolean(products.startsTehran || products.endsTehran)
      : design.productFallbackPath !== '/products'
  )
    throw new BadRequestException(
      'Keep the full product list enabled throughout the campaign or choose the storefront catalog as a replacement.',
    );

  for (const section of design.sections) {
    const { start, end } = sectionWindow(campaign, section);
    if (section.enabled && (start < campaign.startsAt || end > campaign.endsAt || end <= start))
      throw new BadRequestException('Keep section dates inside the campaign window.');
    if (section.slides?.length && section.kind !== 'HERO')
      throw new BadRequestException('Slides belong to the hero section.');
    if (section.artwork && artworkIds(section.artwork).length) {
      if (!section.artwork.mediaId || section.kind === 'HERO' || section.kind === 'COUNTDOWN')
        throw new BadRequestException(
          'Section artwork needs a desktop image in a content section.',
        );
      await validateCampaignPlacementAppearance(tx, 'HOME', section.artwork);
    }
    for (const slide of section.slides ?? []) {
      if (!slide.mediaId)
        throw new BadRequestException('Choose a desktop image for each festival slide.');
      await validateCampaignPlacementAppearance(tx, 'HOME', {
        mediaId: slide.mediaId,
        mobileMediaId: slide.mobileMediaId,
        stillMediaId: slide.stillMediaId,
      });
    }
    if (section.kind === 'BUDGET' && section.entries?.some(({ maxPriceToman }) => !maxPriceToman))
      throw new BadRequestException('Set a maximum price for each budget group.');
  }
  await validateFestivalContent(tx, campaign, design, salesLandingEnabled);
}

function automaticSection(section: FestivalSectionDto) {
  return (
    !section.slugs?.length &&
    (section.kind === 'DISCOUNTS' || section.kind === 'LOW_QUOTA' || section.kind === 'OFFERS')
  );
}

function matchesSection(
  section: FestivalSectionDto,
  product: CampaignProduct,
  campaignIds: ReadonlySet<string>,
) {
  const { campaignOffer, variantCampaignOffer, campaignQuota } = product;
  if (section.kind === 'PICKS') return true;
  if (!product.isAvailable) return false;
  if (section.kind === 'LOW_QUOTA')
    return Boolean(
      campaignQuota &&
      campaignIds.has(campaignQuota.campaignId) &&
      campaignQuota.remaining > 0 &&
      campaignQuota.remaining <= (section.threshold ?? 3),
    );
  return [campaignOffer, variantCampaignOffer].some(
    (offer) =>
      offer?.campaignId &&
      campaignIds.has(offer.campaignId) &&
      (section.kind === 'OFFERS' ||
        (offer.price?.discountPercent ?? 0) >= (section.threshold ?? 10)),
  );
}

@Injectable()
export class FestivalDesignService {
  constructor(
    private readonly db: PrismaService,
    private readonly catalog: CatalogService,
    private readonly mediaUrls: PublicMediaUrlService,
    @Optional() private readonly config?: ConfigService,
  ) {}

  private get salesLandingEnabled() {
    return (
      this.config?.get<boolean>('CAMPAIGN_V2_CHECKOUT_ENABLED') === true &&
      this.config.get<boolean>('CAMPAIGN_PROMOTIONS_ENABLED') !== false
    );
  }

  async editor(campaignId: string): Promise<FestivalDesignEditorDto> {
    const campaign = await this.db.campaign.findUnique({
      where: { id: campaignId },
      select: {
        managementPurpose: true,
        kind: true,
        revision: true,
        landing: { select: { design: true } },
        revisions: {
          where: { action: { in: ['FESTIVAL_EDIT', 'FESTIVAL_RESTORE'] } },
          select: { version: true, recordedAt: true },
          orderBy: { version: 'desc' },
          take: 30,
        },
      },
    });
    if (!campaign) throw new NotFoundException('Campaign not found.');
    if (campaign.managementPurpose === 'SALES')
      throw new BadRequestException('Sales offers do not have a landing.');
    const design = readFestivalDesign(campaign.landing?.design);
    const countdownId = design?.sections.find(({ kind }) => kind === 'COUNTDOWN')?.countdown
      ?.activityId;
    const [templates, assets, countdownActivities] = await Promise.all([
      this.db.festivalThemeTemplate.findMany({
        where: { archivedAt: null },
        orderBy: { name: 'asc' },
        take: 100,
      }),
      this.assets(this.db, design?.sections ?? []),
      campaign.kind === 'FESTIVAL'
        ? this.db.campaign.findMany({
            where: {
              AND: [
                festivalActivities(campaignId),
                {
                  OR: [
                    { archivedAt: null, status: { not: 'ENDED' } },
                    ...(countdownId ? [{ id: countdownId }] : []),
                  ],
                },
              ],
            },
            select: { id: true, name: true, endsAt: true },
            orderBy: [{ endsAt: 'asc' }, { id: 'asc' }],
            take: 100,
          })
        : [],
    ]);
    return {
      revision: campaign.revision,
      design,
      countdownActivities: countdownActivities.map(({ id, name, endsAt }) => ({
        id,
        name,
        endsTehran: formatTehranDate(endsAt),
      })),
      presets: [
        ...festivalThemePresets,
        ...templates.map(({ name, theme }) => ({
          name,
          theme: theme as unknown as FestivalDesignDto['theme'],
        })),
      ],
      media: assets.map((row) => this.media(row)).filter((row) => row !== null),
      history: campaign.revisions.map(({ version, recordedAt }) => ({
        revision: version,
        recordedAt: recordedAt.toISOString(),
      })),
    };
  }

  async save(campaignId: string, input: SaveFestivalDesignDto, actorUserId: string) {
    const design = normalizeDesign(input);
    await this.change(campaignId, input.expectedRevision, actorUserId, async (tx) => {
      if (input.saveThemeAs) {
        await createFestivalTheme(
          tx,
          { name: input.saveThemeAs, theme: design.theme },
          actorUserId,
        );
      }
      return design;
    });
    return this.editor(campaignId);
  }

  async restore(
    campaignId: string,
    expectedRevision: number,
    version: number,
    actorUserId: string,
  ) {
    await this.change(
      campaignId,
      expectedRevision,
      actorUserId,
      async (tx) => {
        const revision = await tx.campaignRevision.findFirst({
          where: { campaignId, version, action: { in: ['FESTIVAL_EDIT', 'FESTIVAL_RESTORE'] } },
          select: { snapshot: true },
        });
        const snapshot = revision?.snapshot;
        const design =
          snapshot && typeof snapshot === 'object' && !Array.isArray(snapshot)
            ? readFestivalDesign(snapshot.design)
            : null;
        if (!design) throw new NotFoundException('Festival version was not found.');
        return design;
      },
      'FESTIVAL_RESTORE',
    );
    return this.editor(campaignId);
  }

  private async change(
    campaignId: string,
    expectedRevision: number,
    actorUserId: string,
    selectDesign: (tx: Prisma.TransactionClient) => Promise<FestivalDesignDto>,
    action = 'FESTIVAL_EDIT',
  ) {
    await this.db.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT id FROM "campaigns" WHERE id = ${campaignId}::uuid FOR UPDATE`;
        const campaign = await tx.campaign.findUnique({
          where: { id: campaignId },
          include: { landing: true },
        });
        if (campaign?.managementPurpose === 'SALES')
          throw new BadRequestException('Sales offers do not have a landing.');
        if (!campaign?.landing)
          throw new NotFoundException('Save the campaign landing before setting a theme.');
        if (campaign.status !== 'DRAFT' || campaign.revision !== expectedRevision)
          throw new ConflictException('Only the current draft revision can be edited.');
        const design = await selectDesign(tx);
        checkFestivalTheme(design.theme);
        await validateSections(tx, campaign, design, this.salesLandingEnabled);
        if (design.themeSource) {
          const previous = readFestivalDesign(campaign.landing.design)?.themeSource;
          const sameSource =
            previous?.name === design.themeSource.name &&
            previous?.version === design.themeSource.version;
          await requireFestivalThemeVersion(
            tx,
            design.themeSource,
            sameSource || action === 'FESTIVAL_RESTORE',
          );
        }
        const version = campaign.revision + 1;
        const stored = JSON.parse(JSON.stringify(design)) as Prisma.InputJsonObject;
        const assets = festivalDesignAssetIds(design.sections);
        await tx.campaignLanding.update({ where: { campaignId }, data: { design: stored } });
        await tx.campaign.update({ where: { id: campaignId }, data: { revision: version } });
        await tx.campaignRevision.create({
          data: {
            campaignId,
            version,
            action,
            actorUserId,
            snapshot: { design: stored },
            ...(assets.length
              ? { festivalAssets: { createMany: { data: assets.map((mediaId) => ({ mediaId })) } } }
              : {}),
          },
        });
      },
      { timeout: 10_000 },
    );
  }

  async preview(
    campaignId: string,
    input: FestivalDesignDto,
    timing?: import('./dto/festival-preview.dto').FestivalPreviewTiming,
    resolve?: (
      tx: Prisma.TransactionClient,
      landing: PreviewLanding,
      design: FestivalDesignDto,
    ) => Promise<{ landing: CampaignLanding; placements: PreviewPlacements }>,
  ): Promise<FestivalPreviewDto> {
    const design = normalizeDesign(input);
    return this.db.$transaction(
      async (tx) => {
        const saved = await tx.campaignLanding.findUnique({
          where: { campaignId },
          include: { campaign: { include: { media: true } } },
        });
        if (!saved) throw new NotFoundException('Campaign landing not found.');
        const { campaign } = saved;
        if (campaign.managementPurpose === 'SALES')
          throw new BadRequestException('Sales offers do not have a landing.');
        checkFestivalTheme(design.theme);
        await validateSections(tx, campaign, design, this.salesLandingEnabled);
        const { landing, placements } = (await resolve?.(tx, saved, design)) ?? {
          landing: saved,
          placements: {},
        };
        const { slug, title, story } = landing;
        const previewTime =
          timing === 'BEFORE'
            ? new Date(+campaign.startsAt - 1)
            : timing === 'AFTER'
              ? campaign.endsAt
              : timing === 'ACTIVE'
                ? campaign.startsAt
                : new Date();
        const offersVisible = timing === undefined || timing === 'ACTIVE';
        const pricing = {
          ...(offersVisible ? { previewCampaignId: campaignId } : {}),
          ...(offersVisible && campaign.kind === 'FESTIVAL' && this.salesLandingEnabled
            ? { festivalPreview: { id: campaignId, at: previewTime } }
            : {}),
          campaignPromotions: offersVisible
            ? await this.catalog.campaignCollectionPromotions(tx, campaignId)
            : [],
        };
        const loaded = await readCampaignProducts(
          this.catalog,
          tx,
          campaign,
          landing,
          1,
          8,
          {},
          {
            includeFilterOptions: true,
            pricing,
          },
        );
        const { facets: _facets, ...products } = loaded;
        return {
          slug,
          title,
          story,
          campaignId,
          endsAt: campaign.endsAt.toISOString(),
          products: offersVisible
            ? products
            : {
                ...products,
                items: products.items.map(
                  ({
                    campaignQuota: _quota,
                    campaignOffer: _offer,
                    variantCampaignOffer: _variantOffer,
                    ...product
                  }) => product,
                ),
              },
          ...(timing ? { timing, previewTime: previewTime.toISOString() } : {}),
          ...(offersVisible ? placements : {}),
          design: await this.project(
            tx,
            campaign,
            landing,
            design,
            loaded,
            previewTime,
            timing === undefined,
            false,
            pricing,
            true,
          ),
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead, timeout: 10_000 },
    );
  }

  async checkPublish(
    tx: Prisma.TransactionClient,
    campaign: Campaign,
    landing: CampaignLanding,
    issues?: FestivalPublicationIssueDto[],
  ) {
    const design = readFestivalDesign(landing.design);
    if (!design) {
      if (campaign.kind === 'FESTIVAL' && landing.design)
        await checkFestivalPublication(
          'landing',
          () => {
            throw new BadRequestException('The saved festival design is invalid.');
          },
          issues,
        );
      return;
    }
    await checkFestivalPublication('theme', () => checkFestivalTheme(design.theme), issues);
    await checkFestivalPublication(
      'landing',
      () => validateSections(tx, campaign, design, this.salesLandingEnabled),
      issues,
    );
  }

  async project(
    tx: Prisma.TransactionClient,
    campaign: Campaign,
    landing: CampaignLanding,
    design: FestivalDesignDto,
    products: CampaignProducts,
    now: Date,
    preview = false,
    rebase = false,
    pricing?: CampaignCollectionPricing,
    keepEmpty = false,
  ): Promise<PublicFestivalDesignDto> {
    const configured = design.sections.filter(({ enabled }) => enabled);
    const windows = preview
      ? []
      : configured.map((section) => ({ section, ...sectionWindow(campaign, section) }));
    const sections = preview
      ? configured
      : windows.filter(({ start, end }) => start <= now && end > now).map(({ section }) => section);
    const linkedOfferIds =
      campaign.kind === 'FESTIVAL' &&
      this.salesLandingEnabled &&
      (!preview || pricing?.festivalPreview) &&
      sections.some(({ kind }) => kind === 'DISCOUNTS' || kind === 'LOW_QUOTA' || kind === 'OFFERS')
        ? (
            await tx.campaign.findMany({
              where: {
                salesFestivalId: campaign.id,
                activityVersion: 2,
                managementPurpose: 'SALES',
                status: 'ACTIVE',
                archivedAt: null,
                startsAt: { lte: now },
                endsAt: { gt: now },
                promotion: { isNot: null },
              },
              select: { id: true },
            })
          ).map(({ id }) => id)
        : [];
    const sectionCampaignIds = new Set([campaign.id, ...linkedOfferIds]);
    const readSource = (source: 'MEMBERS' | 'BEST_SELLING') => {
      if (!sections.some(({ kind, productSource }) => kind === 'PICKS' && productSource === source))
        return [];
      const { selected, qualifiedSalesOnly } = sectionProductCriteria(source);
      return readCampaignProducts(this.catalog, tx, campaign, landing, 1, 24, selected, {
        pricing,
        qualifiedSalesOnly,
      }).then(({ items }) => items);
    };
    const [assets, base, automatic, members, ranked] = await Promise.all([
      this.assets(tx, sections),
      rebase
        ? readCampaignProducts(
            this.catalog,
            tx,
            campaign,
            landing,
            1,
            0,
            {},
            { includeFilterOptions: true },
          )
        : products,
      this.automaticProducts(
        tx,
        campaign,
        landing,
        sections.filter(automaticSection),
        sectionCampaignIds,
        pricing,
      ),
      readSource('MEMBERS'),
      readSource('BEST_SELLING'),
    ]);
    const byId = new Map(assets.map((asset) => [asset.id, asset]));
    const projected: PublicFestivalSectionDto[] = [];
    const rankedSections = new Set(
      sections.filter(({ productSource }) => productSource === 'BEST_SELLING').map(sectionId),
    );
    for (const section of sections) {
      const { kind, title, layout, highlighted } = section;
      const description = section.description || (kind === 'INTRO' ? landing.story : undefined);
      const artwork = section.artwork;
      const view = {
        id: sectionId(section),
        kind,
        title,
        layout,
        ...(description ? { description } : {}),
        ...(highlighted ? { highlighted } : {}),
        ...(artwork?.mediaId
          ? {
              artwork: this.artwork(artwork, byId),
            }
          : {}),
      };
      const limit = section.itemLimit ?? sectionProductLimit;
      if (kind === 'HERO') {
        projected.push({
          ...view,
          slides: (section.slides ?? []).map(
            ({
              title: slideTitle,
              subtitle,
              actionLabel,
              actionPath,
              showText,
              showAction,
              overlay,
              ...artwork
            }) => ({
              title: slideTitle,
              subtitle,
              actionLabel,
              actionPath,
              showText,
              showAction,
              overlay,
              ...this.artwork(artwork, byId),
            }),
          ),
        });
      } else if (kind === 'COUNTDOWN') {
        const deadline = await festivalCountdownEnd(tx, campaign, section);
        projected.push({ ...view, countdownEndsAt: deadline?.toISOString() });
      } else if (kind === 'CATEGORIES') {
        const facetSlugs = (base.facets?.categories ?? []).map(({ value }) => value);
        const eligibleSlugs = new Set(facetSlugs);
        const slugs = (
          section.slugs?.length
            ? section.slugs.filter((slug) => eligibleSlugs.has(slug))
            : facetSlugs
        ).slice(0, limit);
        const rows = slugs.length
          ? await tx.category.findMany({
              where: { slug: { in: slugs }, isActive: true, deletedAt: null },
              include: { image: true, featuredImage: true },
            })
          : [];
        const bySlug = new Map(rows.map((row) => [row.slug, row]));
        const categories = slugs.flatMap((slug) => {
          const row = bySlug.get(slug);
          return row
            ? [
                {
                  slug,
                  name: row.name,
                  media: this.media(row.featuredImage) ?? this.media(row.image),
                },
              ]
            : [];
        });
        projected.push({ ...view, categories });
      } else if (
        kind === 'PICKS' ||
        kind === 'DISCOUNTS' ||
        kind === 'LOW_QUOTA' ||
        kind === 'OFFERS'
      ) {
        let matching = automatic.get(sectionId(section)) ?? [];
        if (section.productSource === 'MEMBERS') matching = members;
        else if (section.productSource === 'BEST_SELLING') matching = ranked;
        else if (section.slugs?.length) {
          const rows = await tx.product.findMany({
            where: { slug: { in: section.slugs }, deletedAt: null, status: 'ACTIVE' },
            select: { slug: true, id: true },
          });
          const ids = new Map(rows.map(({ slug, id }) => [slug, id]));
          matching = (
            await readCampaignProducts(
              this.catalog,
              tx,
              campaign,
              landing,
              1,
              24,
              {},
              { pickedIds: section.slugs.flatMap((slug) => ids.get(slug) ?? []), pricing },
            )
          ).items.filter((product) => matchesSection(section, product, sectionCampaignIds));
        }
        projected.push({
          ...view,
          products: matching.slice(0, limit),
          ...(kind === 'OFFERS' && section.entries?.length ? { entries: section.entries } : {}),
        });
      } else {
        projected.push({
          ...view,
          ...(section.entries?.length ? { entries: section.entries } : {}),
        });
      }
    }
    const changeTimes = windows.flatMap(({ start, end }) =>
      [start, end].filter((time) => time > now && time < campaign.endsAt),
    );
    const nextChange = changeTimes.length
      ? Math.min(...changeTimes.map((time) => time.getTime()))
      : null;
    return {
      theme: design.theme,
      ...((preview || (now >= campaign.startsAt && now < campaign.endsAt)) &&
      !design.sections.some(({ kind, enabled }) => kind === 'PRODUCTS' && enabled) &&
      design.productFallbackPath
        ? { productFallbackPath: design.productFallbackPath }
        : {}),
      sections: removeUnavailableSectionLinks(
        projected.flatMap((section) => {
          if (hasFestivalSectionContent(section, rankedSections.has(section.id ?? '')))
            return [section];
          return keepEmpty || preview ? [{ ...section, empty: true }] : [];
        }),
      ),
      filterCategories: base.facets?.categories ?? [],
      filterBrands: base.facets?.brands ?? [],
      ...(nextChange !== null ? { refreshAt: new Date(nextChange).toISOString() } : {}),
    };
  }

  private async automaticProducts(
    tx: Prisma.TransactionClient,
    campaign: Campaign,
    landing: CampaignLanding,
    sections: FestivalSectionDto[],
    campaignIds: ReadonlySet<string>,
    pricing?: CampaignCollectionPricing,
  ) {
    const results = new Map<string, CampaignProduct[]>();
    if (!sections.length) return results;
    const [campaignPromotions, quotas] = await Promise.all([
      pricing?.campaignPromotions ?? this.catalog.campaignCollectionPromotions(tx),
      sections.some(({ kind }) => kind === 'LOW_QUOTA')
        ? tx.campaignQuota.findMany({
            where: {
              campaignId: { in: [...campaignIds] },
              campaign: { promotion: { isNot: null } },
            },
            select: { productId: true },
          })
        : [],
    ]);
    const promotion = campaignPromotions.find(({ campaignId }) => campaignId === campaign.id);
    const highestProductRate = promotion
      ? readPercentageOverrides(promotion.percentageOverrides).reduce(
          (highest, { variantId, rateBps }) => (variantId ? highest : Math.max(highest, rateBps)),
          promotion.value,
        )
      : 0;
    let pending = sections.filter((section) => {
      if (section.kind === 'LOW_QUOTA') return quotas.length > 0;
      if (campaignIds.size > 1) return true;
      if (!promotion) return false;
      if (section.kind === 'OFFERS') return true;
      return (
        promotion.kind === 'PERCENT' &&
        !promotion.couponCode &&
        promotion.minSubtotalToman === 0 &&
        campaign.audience === 'ALL_CUSTOMERS' &&
        Math.round(Math.min(highestProductRate, promotion.maxDiscountBps) / 100) >=
          (section.threshold ?? 10)
      );
    });
    if (!pending.length) return results;
    const candidateIds = pending.every(({ kind }) => kind === 'LOW_QUOTA')
      ? quotas.map(({ productId }) => productId)
      : campaignIds.size === 1 && promotion?.kind === 'BUNDLE'
        ? [...new Set([...promotion.bundleProductIds, ...quotas.map(({ productId }) => productId)])]
        : undefined;
    let page = 1;
    while (pending.length) {
      const products = await readCampaignProducts(
        this.catalog,
        tx,
        campaign,
        landing,
        page,
        sectionScanSize,
        {},
        { candidateIds, pricing },
      );
      for (const section of pending) {
        const key = sectionId(section);
        const selected = results.get(key) ?? [];
        const remaining = (section.itemLimit ?? sectionProductLimit) - selected.length;
        selected.push(
          ...products.items
            .filter((product) => matchesSection(section, product, campaignIds))
            .slice(0, remaining),
        );
        results.set(key, selected);
      }
      if (page >= products.totalPages) break;
      page += 1;
      pending = pending.filter(
        (section) =>
          results.get(sectionId(section))?.length !== (section.itemLimit ?? sectionProductLimit),
      );
    }
    return results;
  }

  private assets(reader: Pick<Prisma.TransactionClient, 'media'>, sections: FestivalSectionDto[]) {
    const ids = festivalDesignAssetIds(sections);
    return ids.length
      ? reader.media.findMany({ where: { id: { in: ids }, deletedAt: null } })
      : Promise.resolve([]);
  }

  private artwork(
    artwork: FestivalArtworkDto,
    byId: ReadonlyMap<string, Media>,
  ): PublicFestivalArtworkDto {
    const asset = (id?: string, alt?: string) => {
      const row = id ? this.media(byId.get(id)) : null;
      return row && alt !== undefined ? { ...row, altText: alt.trim() } : row;
    };
    return {
      media: asset(artwork.mediaId, artwork.desktopAlt),
      mobileMedia: asset(artwork.mobileMediaId, artwork.mobileAlt),
      stillMedia: asset(artwork.stillMediaId, artwork.stillAlt),
      ...(artwork.fit ? { fit: artwork.fit } : {}),
    };
  }

  private media(asset: Media | null | undefined) {
    return asset && !asset.deletedAt
      ? {
          id: asset.id,
          mimeType: asset.mimeType,
          altText: asset.altText,
          url: this.mediaUrls.resolve(asset.storageKey),
        }
      : null;
  }
}
