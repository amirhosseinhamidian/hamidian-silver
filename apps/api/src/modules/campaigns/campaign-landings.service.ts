import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { DetailedBadRequest } from '../../common/errors/detailed-bad-request';
import { ConfigService } from '@nestjs/config';
import {
  Prisma,
  type Campaign,
  type CampaignPromotion,
  type CampaignBannerSlot,
  type CampaignLanding,
  type CampaignPlacement,
  type Media,
} from '../../generated/prisma/client';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import { recordSeoSlugChange } from '../seo/seo-redirects.service';
import { attachHumanAuditEvent } from '../audit/audit-event';
import { CatalogService } from '../catalog/catalog.service';
import {
  emptyCampaignProducts,
  readCampaignProducts,
  type CampaignProductFilters,
} from './campaign-collection';
import {
  festivalDesignAssetIds,
  FestivalDesignService,
  readFestivalDesign,
} from './festival-design.service';
import {
  activeFestivalPublication,
  festivalPublication,
  publicationPlacements,
  readFestivalPublication,
} from './festival-publication';
import type { FestivalPublicationIssueDto } from './dto/campaign-publication.dto';
import {
  readHistoricalFestivalCollection,
  recordFestivalPublishedMembers,
} from './festival-historical-collection';
import { checkFestivalPublication } from './festival-publication-checks';
import {
  excludeOtherFestivals,
  scheduledFestivalWindow,
  visibleFestivalId,
} from './festival-window';
import { PublicMediaUrlService } from '../catalog/public-media-url.service';
import { catalogCampaignConditions } from '../promotions/promotion-presentation';
import {
  assertUnreservedCampaignPath,
  campaignLandingPath,
  isV2SalesOffer,
  lockCampaignLandingPath,
  salesPageScope,
  salesPageWindow,
} from './sales-campaign-page';
import {
  readCampaignPlacementDisplay,
  validateCampaignPlacementAppearance,
} from './campaign-placement-appearance';
import { formatTehranDate, parseTehranDate } from './campaign-calendar';
import type { CampaignBannerDto, FestivalPageIdentityDto } from './dto/campaign.dto';
import type { FestivalThemeDto } from './dto/festival-design.dto';
import type { RestoreFestivalPublicationDto } from './dto/campaign-landing.dto';
import {
  festivalPublicSlug,
  type FestivalPublicPageEditorDto,
  type SaveFestivalPublicPageDto,
} from './dto/festival-public-page.dto';
import type { FestivalPreviewDraftDto } from './dto/festival-preview.dto';
import {
  collectionRules,
  defaultFestivalMembership,
  festivalMembershipJson,
  prepareFestivalMembership,
  storedFestivalMembership,
} from './festival-membership';
import type {
  CampaignLandingDraftDto,
  CampaignLandingEditorDto,
  CampaignSitemapDto,
  PublicCampaignLandingDto,
  SaveCampaignLandingDto,
  SalesCampaignPageEditorDto,
  SaveSalesCampaignPageDto,
} from './dto/campaign-landing.dto';

const placementMedia = { media: true, mobileMedia: true, stillMedia: true } as const;
const headerSlots = ['NAVIGATION', 'COUNTDOWN'] as const;
const previewSlots = {
  navigation: 'NAVIGATION',
  announcement: 'COUNTDOWN',
  homepageSlide: 'HOME_HERO',
  catalogBanner: 'CATALOG',
  categoryBanner: 'CATEGORY',
  productBanner: 'PRODUCT',
} as const;
type PlacementAppearance = Pick<
  CampaignPlacement,
  'slot' | 'endsAt' | 'desktopHeight' | 'mobileHeight' | 'textColor' | 'navigationEffect'
> & {
  display?: Prisma.JsonValue | Prisma.InputJsonValue;
  media?: Media | null;
  mobileMedia?: Media | null;
  stillMedia?: Media | null;
};
type PlacementSelection = {
  stored: CampaignLanding & { campaign: Campaign & { media: Media | null } };
  candidate: PlacementAppearance &
    Pick<CampaignPlacement, 'priority' | 'mediaId' | 'mobileMediaId' | 'stillMediaId'>;
  published: ReturnType<typeof activeFestivalPublication>;
  landing: CampaignLanding;
};
const productPageSize = 24;
const emptyProducts = emptyCampaignProducts();
const publicationActions = ['PUBLISH', 'PUBLISH_NOW'];
const publishedVersionActions = [...publicationActions, 'EXTEND', 'LIVE_EDIT'];
const activeWindow = (now: Date) =>
  ({
    status: 'ACTIVE',
    managementPurpose: null,
    archivedAt: null,
    startsAt: { lte: now },
    endsAt: { gt: now },
  }) satisfies Prisma.CampaignWhereInput;
const publicOrder: Prisma.CampaignLandingOrderByWithRelationInput[] = [
  { campaign: { startsAt: 'desc' } },
  { campaignId: 'asc' },
];

@Injectable()
export class CampaignLandingsService {
  constructor(
    private readonly db: PrismaService,
    private readonly catalog: CatalogService,
    private readonly mediaUrls: PublicMediaUrlService,
    @Optional() private readonly festivals?: FestivalDesignService,
    @Optional() private readonly config?: ConfigService,
  ) {}

  async salesPageEditor(campaignId: string): Promise<SalesCampaignPageEditorDto> {
    return this.db.$transaction((tx) => this.readSalesPageEditor(tx, campaignId), {
      isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
    });
  }

  private async readSalesPageEditor(
    tx: Prisma.TransactionClient,
    campaignId: string,
  ): Promise<SalesCampaignPageEditorDto> {
    const campaign = await tx.campaign.findUnique({
      where: { id: campaignId },
      include: { landing: { include: { placements: { include: { media: true } } } } },
    });
    if (!campaign) throw new NotFoundException('Campaign not found.');
    if (!isV2SalesOffer(campaign)) throw new BadRequestException('Choose a version 2 sales offer.');
    const landing = campaign.landing;
    return {
      revision: campaign.revision,
      page: landing
        ? {
            slug: landing.slug,
            title: landing.title,
            story: landing.story,
            showCountdown: landing.placements.some(({ slot }) => slot === 'COUNTDOWN'),
            banner: this.media(
              landing.placements.find(({ slot }) => slot === 'HOME')?.media ?? null,
            ),
          }
        : null,
    };
  }

  async saveSalesPage(campaignId: string, input: SaveSalesCampaignPageDto, actorUserId: string) {
    return this.db.$transaction(
      async (tx) => {
        const [locked] = await tx.$queryRaw<
          Array<{ id: string }>
        >`SELECT id FROM "campaigns" WHERE id = ${campaignId}::uuid FOR UPDATE`;
        if (!locked) throw new NotFoundException('Campaign not found.');
        const campaign = await tx.campaign.findUniqueOrThrow({
          where: { id: campaignId },
          include: { landing: { select: { slug: true, title: true } } },
        });
        if (!isV2SalesOffer(campaign))
          throw new BadRequestException('Choose a version 2 sales offer.');
        if (campaign.status !== 'DRAFT' || campaign.revision !== input.expectedRevision)
          throw new ConflictException('Only the current draft revision can be edited.');
        const previous = campaign.landing;
        const page = input.page;
        if (page) {
          await lockCampaignLandingPath(tx, page.slug);
          await assertUnreservedCampaignPath(tx, page.slug);
          await this.assertSalesPagePath(tx, campaignId, page.slug);
          await this.checkSalesBanner(tx, page.bannerMediaId);
          const values = { slug: page.slug, title: page.title, story: page.story };
          await tx.campaignLanding.upsert({
            where: { campaignId },
            create: {
              campaignId,
              ...values,
              seoMode: 'TEMPORARY',
              collectionMode: 'FILTERED',
              filters: {},
            },
            update: values,
          });
          await tx.campaignPlacement.deleteMany({ where: { campaignId } });
          const placements: Prisma.CampaignPlacementCreateManyInput[] = [];
          if (page.bannerMediaId)
            placements.push({ campaignId, slot: 'HOME', priority: 0, mediaId: page.bannerMediaId });
          if (page.showCountdown) placements.push({ campaignId, slot: 'COUNTDOWN', priority: 0 });
          if (placements.length) await tx.campaignPlacement.createMany({ data: placements });
        } else if (previous) {
          await lockCampaignLandingPath(tx, previous.slug);
          await tx.campaignLanding.delete({ where: { campaignId } });
        } else {
          return { revision: campaign.revision, page: null };
        }
        const { revision } = await tx.campaign.update({
          where: { id: campaignId },
          data: { revision: { increment: 1 } },
          select: { revision: true },
        });
        await tx.campaignRevision.create({
          data: {
            campaignId,
            version: revision,
            actorUserId,
            action: 'SALES_PAGE_EDIT',
            snapshot: {
              previousSalesPage: previous,
              salesPage: page ? { ...page, bannerMediaId: page.bannerMediaId ?? null } : null,
            },
          },
        });
        return this.readSalesPageEditor(tx, campaignId);
      },
      { timeout: 10_000 },
    );
  }

  private async assertSalesPagePath(
    tx: Prisma.TransactionClient,
    campaignId: string,
    slug: string,
  ) {
    const collision = await tx.campaignLanding.findFirst({
      where: { slug, campaignId: { not: campaignId } },
      select: { campaignId: true },
    });
    if (collision) throw new ConflictException('The landing path is already assigned.');
  }

  private async checkSalesBanner(tx: Prisma.TransactionClient, mediaId?: string | null) {
    if (
      mediaId &&
      !(await tx.media.findFirst({
        where: {
          id: mediaId,
          deletedAt: null,
          mimeType: { in: ['image/jpeg', 'image/png', 'image/webp', 'image/avif'] },
        },
        select: { id: true },
      }))
    )
      throw new BadRequestException('Choose an available campaign image.');
  }

  async validateSalesPageForPublication(
    tx: Prisma.TransactionClient,
    campaign: Campaign,
    rule: CampaignPromotion | null,
  ) {
    const landing = await tx.campaignLanding.findUnique({
      where: { campaignId: campaign.id },
      include: { placements: true },
    });
    if (!landing) return;
    await lockCampaignLandingPath(tx, landing.slug);
    await this.assertSalesPagePath(tx, campaign.id, landing.slug);
    await this.checkSalesBanner(
      tx,
      landing.placements.find(({ slot }) => slot === 'HOME')?.mediaId,
    );
    const scope = salesPageScope(campaign, rule);
    if (!scope) return;
    const { total } = await readCampaignProducts(
      this.catalog,
      tx,
      scope.campaign,
      landing,
      1,
      0,
      {},
      { candidateIds: scope.candidateIds },
    );
    if (total === 0) throw new BadRequestException('The sales page has no sellable products.');
  }

  async editor(campaignId: string): Promise<CampaignLandingEditorDto> {
    const campaign = await this.db.campaign.findUnique({
      where: { id: campaignId },
      select: {
        kind: true,
        managementPurpose: true,
        archivedAt: true,
        status: true,
        startsAt: true,
        revision: true,
        landing: { include: { placements: { include: placementMedia } } },
      },
    });
    if (!campaign) throw new NotFoundException('Campaign not found.');
    this.assertLandingKind(campaign);
    const landing = campaign.landing;
    if (!landing) return { revision: campaign.revision, landing: null };
    const membership = storedFestivalMembership(landing.filters);
    const sourceId = membership?.config.sourceId;
    const [products, versions, categories, targets, membershipSource] = await Promise.all([
      this.db.product.findMany({
        where: { id: { in: landing.manualProductIds } },
        select: { id: true, slug: true },
      }),
      campaign.kind === 'FESTIVAL'
        ? this.db.campaignRevision.findMany({
            where: {
              campaignId,
              action: { in: publishedVersionActions },
              snapshot: { path: ['publishedLanding', 'schemaVersion'], equals: 1 },
            },
            select: { version: true, recordedAt: true },
            orderBy: { version: 'desc' },
            take: 30,
          })
        : [],
      this.db.category.findMany({
        where: {
          id: {
            in: landing.placements.flatMap((row) =>
              row.slot === 'CATEGORY' && row.targetId ? [row.targetId] : [],
            ),
          },
        },
        select: { id: true, slug: true },
      }),
      this.db.product.findMany({
        where: {
          id: {
            in: landing.placements.flatMap((row) =>
              row.slot === 'PRODUCT' && row.targetId ? [row.targetId] : [],
            ),
          },
        },
        select: { id: true, slug: true },
      }),
      sourceId
        ? this.db.campaignLanding.findUnique({
            where: { campaignId: sourceId },
            select: { title: true },
          })
        : null,
    ]);
    const slugs = new Map(products.map((row) => [row.id, row.slug]));
    return {
      revision: campaign.revision,
      prelaunchPublic:
        landing.prelaunchEnabled &&
        campaign.kind === 'FESTIVAL' &&
        !campaign.archivedAt &&
        campaign.status === 'SCHEDULED' &&
        campaign.startsAt > new Date(),
      membershipSourceTitle: membershipSource?.title,
      publishedVersions: versions.map(({ version, recordedAt }) => ({
        version,
        recordedAt: recordedAt.toISOString(),
      })),
      placementMedia: landing.placements
        .filter(
          ({ mediaId, mobileMediaId, stillMediaId }) => mediaId || mobileMediaId || stillMediaId,
        )
        .map((row) => ({
          slot: row.slot,
          media: this.media(row.media),
          mobileMedia: this.media(row.mobileMedia),
          stillMedia: this.media(row.stillMedia),
        })),
      landing: {
        slug: landing.slug,
        seoMode: landing.seoMode,
        title: landing.title,
        story: landing.story,
        collectionMode: landing.collectionMode,
        filters: collectionRules(landing.filters),
        festivalMembership: membership?.config,
        manualProductSlugs: landing.manualProductIds.flatMap((id) => slugs.get(id) ?? []),
        placements: landing.placements.map((row) => ({
          slot: row.slot,
          priority: row.priority,
          targetSlug:
            (row.slot === 'CATEGORY' ? categories : targets).find(({ id }) => id === row.targetId)
              ?.slug ?? row.targetId,
          startsTehran: row.startsAt ? formatTehranDate(row.startsAt) : null,
          endsTehran: row.endsAt ? formatTehranDate(row.endsAt) : null,
          appearance: {
            mediaId: row.mediaId,
            mobileMediaId: row.mobileMediaId,
            stillMediaId: row.stillMediaId,
            desktopHeight: row.desktopHeight,
            mobileHeight: row.mobileHeight,
            textColor: row.textColor,
            navigationEffect: row.navigationEffect,
            display: readCampaignPlacementDisplay(row.display),
          },
        })),
      },
    };
  }

  async recordPublication(
    tx: Prisma.TransactionClient,
    campaign: Campaign,
    mode?: 'extend' | 'live-edit',
  ) {
    const landing = await tx.campaignLanding.findUniqueOrThrow({
      where: { campaignId: campaign.id },
      include: { placements: true },
    });
    const previous = mode
      ? activeFestivalPublication(landing.publication, campaign.revision - 1)
      : null;
    const publishedLanding = previous
      ? {
          ...previous,
          version: campaign.revision,
          presentation:
            mode === 'live-edit'
              ? { ...previous.presentation, name: campaign.name, message: campaign.message }
              : previous.presentation,
        }
      : {
          ...festivalPublication(campaign, landing),
          ...(!mode && landing.seoMode === 'RECURRING'
            ? { membershipRevision: await recordFestivalPublishedMembers(tx, campaign, landing) }
            : {}),
        };
    await tx.campaignLanding.update({
      where: { campaignId: campaign.id },
      data: { publication: publishedLanding },
    });
    const mediaIds = new Set([
      publishedLanding.presentation.mediaId,
      ...festivalDesignAssetIds(
        readFestivalDesign(publishedLanding.landing.design)?.sections ?? [],
      ),
      ...publishedLanding.placements.flatMap(({ mediaId, mobileMediaId, stillMediaId }) => [
        mediaId,
        mobileMediaId,
        stillMediaId,
      ]),
    ]);
    return { publishedLanding, mediaIds: [...mediaIds].filter((id): id is string => Boolean(id)) };
  }

  async restorePublication(
    campaignId: string,
    input: RestoreFestivalPublicationDto,
    actorUserId: string,
  ) {
    await this.db.$transaction(
      async (tx) => {
        const [locked] = await tx.$queryRaw<
          Array<{ id: string }>
        >`SELECT id FROM "campaigns" WHERE id = ${campaignId}::uuid FOR UPDATE`;
        if (!locked) throw new NotFoundException('Campaign not found.');
        const campaign = await tx.campaign.findUniqueOrThrow({
          where: { id: campaignId },
          include: { landing: true },
        });
        if (
          campaign.kind !== 'FESTIVAL' ||
          campaign.status !== 'DRAFT' ||
          campaign.revision !== input.expectedRevision
        ) {
          throw new ConflictException(
            'Only the current festival draft can restore a published version.',
          );
        }
        const source = await tx.campaignRevision.findFirst({
          where: { campaignId, version: input.version, action: { in: publishedVersionActions } },
          select: { snapshot: true },
        });
        const snapshot = source?.snapshot;
        const publication = readFestivalPublication(
          snapshot && typeof snapshot === 'object' && !Array.isArray(snapshot)
            ? snapshot.publishedLanding
            : undefined,
        );
        if (
          !publication ||
          !campaign.landing ||
          publication.landing.seoMode !== campaign.landing.seoMode
        ) {
          throw new NotFoundException('Published festival version not found.');
        }

        const { filters, design, slug: _historicSlug, ...landing } = publication.landing;
        const placements = publicationPlacements(publication);
        const restoredCampaign = { ...campaign, ...publication.presentation };
        await this.validateLandingContents(
          tx,
          restoredCampaign,
          { ...campaign.landing, ...publication.landing },
          placements,
        );
        if (
          restoredCampaign.mediaId &&
          !(await tx.media.findFirst({
            where: { id: restoredCampaign.mediaId, deletedAt: null },
            select: { id: true },
          }))
        ) {
          throw new BadRequestException('Choose an available campaign image.');
        }
        await tx.campaignLanding.update({
          where: { campaignId },
          data: {
            ...landing,
            filters: filters as Prisma.InputJsonValue,
            design: design === null ? Prisma.DbNull : design,
          },
        });
        await tx.campaignPlacement.deleteMany({ where: { campaignId } });
        if (placements.length) {
          await tx.campaignPlacement.createMany({
            data: placements.map(({ display, ...row }) => ({
              ...row,
              campaignId,
              display: display === null ? Prisma.DbNull : display,
            })),
          });
        }
        const updated = await tx.campaign.update({
          where: { id: campaignId },
          data: { ...publication.presentation, revision: { increment: 1 } },
        });
        await tx.campaignRevision.create({
          data: {
            campaignId,
            version: updated.revision,
            actorUserId,
            action: 'PUBLICATION_RESTORE',
            snapshot: {
              restoredFromVersion: publication.version,
              landing: publication.landing,
              placements: publication.placements,
              presentation: publication.presentation,
            },
          },
        });
      },
      { timeout: 10_000 },
    );
    const editor = await this.editor(campaignId);
    return attachHumanAuditEvent(editor, {
      title: `نسخهٔ منتشرشدهٔ ${input.version} در پیش‌نویس جشنواره بازیابی شد.`,
      entityName: editor.landing?.title ?? null,
      operationType: 'UPDATE',
      changes: [
        {
          field: 'publishedVersion',
          label: 'نسخهٔ بازیابی‌شده',
          before: null,
          after: input.version,
        },
      ],
    });
  }

  async preview(campaignId: string, input: CampaignLandingDraftDto) {
    return this.db.$transaction(
      async (tx) => {
        const campaign = await tx.campaign.findUnique({ where: { id: campaignId } });
        if (!campaign) throw new NotFoundException('Campaign not found.');
        this.assertLandingKind(campaign);
        const prepared = await this.prepare(tx, campaign, input);
        const { total } = await this.readCollection(tx, campaign, prepared, 1, 0);
        return { total };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead, timeout: 10_000 },
    );
  }

  previewDesign(
    campaignId: string,
    { landing: draft, timing, ...design }: FestivalPreviewDraftDto,
  ) {
    if (!this.festivals) throw new NotFoundException('Festival design not found.');
    return this.festivals.preview(campaignId, design, timing, async (tx, saved, normalized) => {
      const { campaign } = saved;
      this.assertLandingKind(campaign);
      const prepared = draft ? await this.prepare(tx, campaign, draft) : undefined;
      const landing = prepared
        ? { ...saved, ...prepared, filters: prepared.filters as Prisma.JsonObject }
        : saved;
      let rows: (PlacementAppearance & Pick<CampaignPlacement, 'startsAt'>)[];
      if (prepared) {
        const selected = prepared.placements.filter(({ slot }) => slot !== 'HOME');
        const ids = [
          ...new Set(
            selected.flatMap(({ mediaId, mobileMediaId, stillMediaId }) =>
              [mediaId, mobileMediaId, stillMediaId].filter((id): id is string => Boolean(id)),
            ),
          ),
        ];
        const assets = ids.length
          ? await tx.media.findMany({ where: { id: { in: ids }, deletedAt: null } })
          : [];
        const byId = new Map(assets.map((asset) => [asset.id, asset]));
        rows = selected.map((row) => ({
          ...row,
          media: byId.get(row.mediaId ?? ''),
          mobileMedia: byId.get(row.mobileMediaId ?? ''),
          stillMedia: byId.get(row.stillMediaId ?? ''),
        }));
      } else {
        rows = await tx.campaignPlacement.findMany({
          where: { campaignId, slot: { in: Object.values(previewSlots) } },
          include: placementMedia,
        });
      }
      const placements =
        timing === 'ACTIVE'
          ? rows.filter(
              ({ startsAt, endsAt }) =>
                (!startsAt || startsAt <= campaign.startsAt) &&
                (!endsAt || campaign.startsAt < endsAt),
            )
          : rows;
      return {
        landing,
        placements: Object.fromEntries(
          Object.entries(previewSlots).flatMap(([key, slot]) => {
            const placement = placements.find((value) => value.slot === slot);
            return placement
              ? [[key, this.projectPlacement(campaign, landing, placement, normalized.theme)]]
              : [];
          }),
        ),
      };
    });
  }

  async save(
    campaignId: string,
    input: SaveCampaignLandingDto,
    actorUserId: string,
  ): Promise<CampaignLandingEditorDto> {
    await this.db.$transaction(
      async (tx) => {
        const [locked] = await tx.$queryRaw<
          Array<{ id: string }>
        >`SELECT id FROM "campaigns" WHERE id = ${campaignId}::uuid FOR UPDATE`;
        if (!locked) throw new NotFoundException('Campaign not found.');
        const campaign = await tx.campaign.findUniqueOrThrow({
          where: { id: campaignId },
          include: { landing: true },
        });
        this.assertLandingKind(campaign);
        if (campaign.status !== 'DRAFT' || campaign.revision !== input.expectedRevision) {
          throw new ConflictException('Only the current draft revision can be edited.');
        }
        await this.checkDraftPath(tx, campaignId, input, campaign.landing);

        const { placements, ...landing } = await this.prepare(tx, campaign, input);
        await tx.campaignLanding.upsert({
          where: { campaignId },
          create: { campaignId, ...landing },
          update: landing,
        });
        await tx.campaignPlacement.deleteMany({ where: { campaignId } });
        if (placements.length) {
          await tx.campaignPlacement.createMany({
            data: placements.map((placement) => ({ campaignId, ...placement })),
          });
        }
        const updated = await tx.campaign.update({
          where: { id: campaignId },
          data: { revision: { increment: 1 } },
        });
        await tx.campaignRevision.create({
          data: {
            campaignId,
            version: updated.revision,
            actorUserId,
            action: 'LANDING_EDIT',
            snapshot: {
              ...updated,
              archivedAt: updated.archivedAt?.toISOString() ?? null,
              startsAt: updated.startsAt.toISOString(),
              endsAt: updated.endsAt.toISOString(),
              createdAt: updated.createdAt.toISOString(),
              updatedAt: updated.updatedAt.toISOString(),
              landing,
              placements: placements.map((placement) => ({
                ...placement,
                startsAt: placement.startsAt?.toISOString() ?? null,
                endsAt: placement.endsAt?.toISOString() ?? null,
              })),
            },
          },
        });
      },
      { timeout: 10_000 },
    );
    return this.editor(campaignId);
  }

  async saveFestivalPageIdentity(
    tx: Prisma.TransactionClient,
    campaignId: string,
    input: FestivalPageIdentityDto,
    version2 = false,
  ) {
    const saved = await tx.campaignLanding.findUnique({
      where: { campaignId },
      select: { slug: true, seoMode: true },
    });
    await this.checkDraftPath(tx, campaignId, input, saved);
    const { slug, seoMode, title, story } = input;
    return tx.campaignLanding.upsert({
      where: { campaignId },
      create: {
        campaignId,
        slug,
        seoMode,
        title,
        story,
        collectionMode: 'FILTERED',
        filters: {
          minimumQuantity: 1,
          ...(version2
            ? { festivalMembership: festivalMembershipJson(defaultFestivalMembership) }
            : {}),
        },
      },
      update: { title, story },
      select: { title: true, story: true, slug: true, seoMode: true },
    });
  }

  private async checkDraftPath(
    tx: Prisma.TransactionClient,
    campaignId: string,
    input: Pick<CampaignLanding, 'slug' | 'seoMode'>,
    saved: Pick<CampaignLanding, 'slug' | 'seoMode'> | null,
  ) {
    if (saved && (saved.slug !== input.slug || saved.seoMode !== input.seoMode)) {
      throw new BadRequestException('The saved landing path and SEO mode are fixed.');
    }
    await lockCampaignLandingPath(tx, input.slug);
    await assertUnreservedCampaignPath(tx, input.slug);
    const collision = await tx.campaignLanding.findFirst({
      where: {
        slug: input.slug,
        campaignId: { not: campaignId },
        OR: [
          { campaign: { managementPurpose: 'SALES', activityVersion: 2 } },
          {
            campaign: { managementPurpose: null },
            ...(input.seoMode === 'RECURRING' ? { seoMode: 'TEMPORARY' } : {}),
          },
        ],
      },
      select: { campaignId: true },
    });
    if (collision) throw new ConflictException('The landing path is already assigned.');
  }

  async validateForPublication(
    tx: Prisma.TransactionClient,
    campaign: Campaign,
    now: Date,
    issues?: FestivalPublicationIssueDto[],
  ) {
    if (campaign.managementPurpose === 'SALES') return;
    const landing = await tx.campaignLanding.findUnique({
      where: { campaignId: campaign.id },
      include: { placements: true },
    });
    if (!landing) {
      if (campaign.kind === 'FESTIVAL') {
        await checkFestivalPublication(
          'landing',
          () => {
            throw new BadRequestException('A festival needs a landing before publication.');
          },
          issues,
        );
      }
      return;
    }
    await this.lockPath(tx, landing.slug);
    const overlap = await tx.campaignLanding.findFirst({
      where: {
        slug: landing.slug,
        campaignId: { not: campaign.id },
        campaign: {
          OR: [
            { managementPurpose: 'SALES', activityVersion: 2 },
            {
              managementPurpose: null,
              ...(campaign.kind !== 'FESTIVAL' && landing.seoMode !== 'RECURRING'
                ? { kind: 'FESTIVAL' }
                : {}),
            },
          ],
          status: { in: ['APPROVED', 'SCHEDULED', 'ACTIVE', 'PAUSED'] },
          startsAt: { lt: campaign.endsAt },
          endsAt: { gt: campaign.startsAt > now ? campaign.startsAt : now },
        },
      },
      select: { campaignId: true },
    });
    if (overlap)
      await checkFestivalPublication(
        'landing',
        () => {
          throw new ConflictException(
            'Another campaign uses this landing path in the same period.',
          );
        },
        issues,
      );
    await this.validateLandingContents(tx, campaign, landing, landing.placements, issues);
  }

  async validateFestivalCopy(tx: Prisma.TransactionClient, campaign: Campaign) {
    const landing = await tx.campaignLanding.findUnique({
      where: { campaignId: campaign.id },
      include: { placements: true },
    });
    if (landing) await this.validateLandingContents(tx, campaign, landing, landing.placements);
  }

  private async validateLandingContents(
    tx: Prisma.TransactionClient,
    campaign: Campaign,
    landing: CampaignLanding,
    placements: Omit<CampaignPlacement, 'campaignId'>[],
    issues?: FestivalPublicationIssueDto[],
  ) {
    for (const placement of placements) {
      await checkFestivalPublication(
        'placements',
        async () => {
          this.checkWindow(campaign, placement);
          if (campaign.kind !== 'FESTIVAL') return;
          const display = readCampaignPlacementDisplay(placement.display);
          await validateCampaignPlacementAppearance(tx, placement.slot, { ...placement, display });
          if (placement.targetId) {
            const target =
              placement.slot === 'CATEGORY'
                ? await tx.category.findFirst({
                    where: { id: placement.targetId, isActive: true, deletedAt: null },
                    select: { id: true },
                  })
                : await tx.product.findFirst({
                    where: { id: placement.targetId, status: 'ACTIVE', deletedAt: null },
                    select: { id: true },
                  });
            if (!target) throw new BadRequestException('Select a published banner target.');
          }
        },
        issues,
      );
    }
    await this.festivals?.checkPublish(tx, campaign, landing, issues);
    await checkFestivalPublication(
      'products',
      async () => {
        const { total } = await readCampaignProducts(
          this.catalog,
          tx,
          campaign,
          landing,
          1,
          0,
          {},
          { forceInStock: true },
        );
        if (total === 0) throw new BadRequestException('The collection has no sellable products.');
      },
      issues,
    );
  }

  async publicLanding(
    slug: string,
    page: number,
    now = new Date(),
    selected: CampaignProductFilters = {},
    productsOnly = false,
  ): Promise<PublicCampaignLandingDto> {
    return this.db.$transaction(
      async (tx) => {
        const salesEnabled =
          this.config?.get<boolean>('CAMPAIGN_V2_CHECKOUT_ENABLED') === true &&
          this.config.get<boolean>('CAMPAIGN_PROMOTIONS_ENABLED') !== false;
        const { live, prelaunch, stored } = await this.selectPublicLanding(
          tx,
          slug,
          now,
          salesEnabled,
        );
        if (!stored || (!live && productsOnly) || (prelaunch && page > 1))
          throw new NotFoundException('Campaign landing not found.');
        if (live && isV2SalesOffer(live.campaign))
          return this.publicSalesPage(tx, live, page, selected);
        const published = live
          ? activeFestivalPublication(stored.publication, stored.campaign.revision)
          : readFestivalPublication(stored.publication);
        const campaign = await this.publicPresentation(tx, stored.campaign, published);
        const landing = { ...stored, ...published?.landing, slug: stored.slug, campaign };
        const showOffer =
          live && this.config?.get<boolean>('CAMPAIGN_PROMOTIONS_ENABLED') !== false;
        const design = showOffer && !productsOnly ? readFestivalDesign(landing.design) : null;
        const historical = campaign.kind === 'FESTIVAL' && !live && !prelaunch;
        const group = {
          scopeCategory: selected.scopeCategory,
          maxPriceToman: selected.maxPriceToman,
        };
        const collectionSelection = campaign.kind === 'FESTIVAL' ? group : selected;
        const rebase = Object.values(collectionSelection).some((value) => value !== undefined);
        const loaded = live
          ? await this.publicCollection(
              tx,
              landing.campaign,
              landing,
              page,
              productPageSize,
              collectionSelection,
              Boolean(design && this.festivals && !rebase),
            )
          : historical
            ? await readHistoricalFestivalCollection(
                this.catalog,
                tx,
                campaign,
                published,
                now,
                page,
                productPageSize,
                group,
              )
            : emptyProducts;
        const { facets: _facets, ...products } = loaded;
        if (page > 1 && page > products.totalPages)
          throw new NotFoundException('Collection page not found.');
        const projected =
          design && this.festivals
            ? await this.festivals.project(
                tx,
                landing.campaign,
                landing,
                design,
                loaded,
                now,
                false,
                rebase,
              )
            : null;
        return {
          slug: landing.slug,
          title: landing.title,
          ...(projected
            ? {
                design: projected,
                campaignId: landing.campaignId,
                endsAt: landing.campaign.endsAt.toISOString(),
              }
            : {}),
          story: landing.story,
          ...(published ? { publicationVersion: published.version } : {}),
          seoMode: landing.seoMode,
          isFestival: landing.campaign.kind === 'FESTIVAL',
          ...(historical
            ? {
                historicalStatus:
                  campaign.status === 'PAUSED' && campaign.endsAt > now ? 'PAUSED' : 'ENDED',
              }
            : {}),
          ...(prelaunch ? { upcomingStartsAt: campaign.startsAt.toISOString() } : {}),
          ...(campaign.kind === 'FESTIVAL' && !productsOnly
            ? {
                seo: await this.publicFestivalSeo(
                  tx,
                  landing,
                  Boolean(live && published),
                  products.total,
                ),
              }
            : {}),
          active: Boolean(live),
          media: this.media(landing.campaign.media),
          ctaPath: showOffer
            ? campaign.kind === 'FESTIVAL'
              ? campaignLandingPath(landing.slug)
              : (landing.campaign.ctaPath ?? '/products')
            : '/products',
          ctaLabel: showOffer
            ? (landing.campaign.ctaLabel ?? 'مشاهدهٔ محصولات')
            : 'مشاهدهٔ محصولات فروشگاه',
          products,
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead, timeout: 10_000 },
    );
  }

  private async selectPublicLanding(
    tx: Prisma.TransactionClient,
    slug: string,
    now: Date,
    includeSales: boolean,
  ) {
    const include = { campaign: { include: { media: true } } } as const;
    const live = await tx.campaignLanding.findFirst({
      where: {
        slug,
        campaign: {
          AND: [
            { OR: [activeWindow(now), ...(includeSales ? [salesPageWindow(now)] : [])] },
            excludeOtherFestivals(await visibleFestivalId(tx, now)),
          ],
        },
      },
      include,
      orderBy: publicOrder,
    });
    if (live) return { live, prelaunch: null, stored: live };
    const prelaunch = await tx.campaignLanding.findFirst({
      where: {
        slug,
        prelaunchEnabled: true,
        campaign: scheduledFestivalWindow(now),
      },
      include,
      orderBy: [{ campaign: { startsAt: 'asc' } }, { campaignId: 'asc' }],
    });
    return { live, prelaunch, stored: prelaunch ?? (await this.archivedLanding(tx, slug, now)) };
  }

  private festivalIndexable(
    landing: Pick<CampaignLanding, 'seoMode' | 'seoApprovedRevision' | 'title' | 'story'>,
    campaign: Pick<Campaign, 'revision'>,
    active: boolean,
    total: number,
  ) {
    return (
      active &&
      total > 0 &&
      landing.seoMode === 'RECURRING' &&
      landing.seoApprovedRevision === campaign.revision &&
      landing.story.trim().length >= 30 &&
      landing.story.trim() !== landing.title.trim()
    );
  }

  private async publicFestivalSeo(
    tx: Prisma.TransactionClient,
    landing: CampaignLanding & { campaign: Campaign & { media: Media | null } },
    live: boolean,
    total: number,
  ) {
    const shareImage = landing.shareImageId
      ? await tx.media.findFirst({
          where: { id: landing.shareImageId, deletedAt: null, mimeType: { startsWith: 'image/' } },
        })
      : null;
    return {
      title: landing.seoTitle ?? landing.title,
      description: landing.seoDescription ?? landing.story.slice(0, 160),
      indexable: this.festivalIndexable(landing, landing.campaign, live, total),
      shareImage: this.media(shareImage ?? landing.campaign.media),
    };
  }

  private async festivalPublicPageRecord(tx: Prisma.TransactionClient, campaignId: string) {
    const landing = await tx.campaignLanding.findFirst({
      where: { campaignId, campaign: { kind: 'FESTIVAL', archivedAt: null } },
      include: { campaign: true },
    });
    if (!landing) throw new NotFoundException('Festival public page not found.');
    return landing;
  }

  async festivalPublicPageEditor(campaignId: string): Promise<FestivalPublicPageEditorDto> {
    return this.db.$transaction(
      async (tx) => {
        const row = await this.festivalPublicPageRecord(tx, campaignId);
        const { stored, live } = await this.selectPublicLanding(tx, row.slug, new Date(), false);
        const {
          slug,
          seoMode,
          prelaunchEnabled,
          updatedAt,
          seoTitle,
          seoDescription,
          shareImageId,
        } = row;
        return {
          slug,
          prelaunchEnabled,
          seoTitle,
          seoDescription,
          shareImageId,
          updatedAt: updatedAt.toISOString(),
          recurring: seoMode === 'RECURRING',
          canRename: stored?.campaignId === campaignId && row.campaign.status !== 'DRAFT',
          shareImage: this.media(
            shareImageId
              ? await tx.media.findFirst({
                  where: { id: shareImageId, deletedAt: null, mimeType: { startsWith: 'image/' } },
                })
              : null,
          ),
          indexApproved: row.seoApprovedRevision === row.campaign.revision,
          canApproveIndexing:
            live?.campaignId === campaignId &&
            seoMode === 'RECURRING' &&
            Boolean(activeFestivalPublication(row.publication, row.campaign.revision)),
          defaultTitle: row.title,
          defaultDescription: row.story.slice(0, 160),
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }

  async saveFestivalPublicPage(campaignId: string, input: SaveFestivalPublicPageDto) {
    const changes = await this.db.$transaction(
      async (tx) => {
        const initial = await this.festivalPublicPageRecord(tx, campaignId);
        for (const slug of [...new Set([initial.slug, input.slug])].sort()) {
          await lockCampaignLandingPath(tx, slug);
        }
        const saved = await this.festivalPublicPageRecord(tx, campaignId);
        if (
          saved.slug !== initial.slug ||
          saved.updatedAt.toISOString() !== input.expectedUpdatedAt
        )
          throw new ConflictException('Reload the public page settings before saving.');
        const seoTitle = input.seoTitle?.trim() || null;
        const seoDescription = input.seoDescription?.trim() || null;
        const shareImageId = input.shareImageId ?? null;
        if ([seoTitle, seoDescription].some((value) => value?.includes('\0')))
          throw new BadRequestException('Enter valid SEO text.');
        if (
          shareImageId &&
          !(await tx.media.findFirst({
            where: { id: shareImageId, deletedAt: null, mimeType: { startsWith: 'image/' } },
            select: { id: true },
          }))
        )
          throw new BadRequestException('Choose an available sharing image.');

        const { live, stored } = await this.selectPublicLanding(tx, saved.slug, new Date(), false);
        const renamed = saved.slug !== input.slug;
        if (renamed) {
          if (!input.confirmPathChange || stored?.campaignId !== campaignId)
            throw new BadRequestException(
              'Confirm the change on the currently public festival page.',
            );
          await this.renamePublicFestivalPath(tx, saved, input.slug);
        }

        let seoApprovedRevision: number | null = null;
        if (input.approveIndexing) {
          const publication = activeFestivalPublication(saved.publication, saved.campaign.revision);
          if (!publication || live?.campaignId !== campaignId || saved.seoMode !== 'RECURRING')
            throw new BadRequestException('Approve indexing on an active recurring festival.');
          const contents = { ...saved, ...publication.landing, slug: input.slug };
          const { total } = await this.publicCollection(tx, saved.campaign, contents, 1, 0);
          if (
            !this.festivalIndexable(
              { ...contents, seoApprovedRevision: saved.campaign.revision },
              saved.campaign,
              true,
              total,
            )
          )
            throw new BadRequestException(
              'Add distinct content and available products before approving indexing.',
            );
          seoApprovedRevision = saved.campaign.revision;
        }
        const settings = {
          seoTitle,
          seoDescription,
          shareImageId,
          prelaunchEnabled: input.prelaunchEnabled,
          seoApprovedRevision,
        };
        // Keep public URL and review settings separate from immutable commercial snapshots.
        const updated = await tx.campaignLanding.updateMany({
          where: {
            campaignId,
            ...(renamed ? { slug: input.slug } : { updatedAt: saved.updatedAt }),
          },
          data: { ...settings, updatedAt: new Date(Math.max(Date.now(), +saved.updatedAt + 1)) },
        });
        if (updated.count !== 1)
          throw new ConflictException('Reload the public page settings before saving.');
        return {
          before: {
            slug: saved.slug,
            seoTitle: saved.seoTitle,
            seoDescription: saved.seoDescription,
            shareImageId: saved.shareImageId,
            prelaunchEnabled: saved.prelaunchEnabled,
            seoApprovedRevision: saved.seoApprovedRevision,
          },
          after: { slug: input.slug, ...settings },
        };
      },
      { timeout: 10_000 },
    );
    return attachHumanAuditEvent(await this.festivalPublicPageEditor(campaignId), {
      title: 'تنظیمات عمومی و سئوی جشنواره ثبت شد.',
      entityName: null,
      operationType: 'UPDATE',
      changes: [
        {
          field: 'slug',
          label: 'نامک عمومی',
          before: changes.before.slug,
          after: changes.after.slug,
        },
        {
          field: 'seoTitle',
          label: 'عنوان سئو',
          before: changes.before.seoTitle,
          after: changes.after.seoTitle,
        },
        {
          field: 'seoDescription',
          label: 'توضیح سئو',
          before: changes.before.seoDescription,
          after: changes.after.seoDescription,
        },
        {
          field: 'shareImageId',
          label: 'تصویر اشتراک‌گذاری',
          before: changes.before.shareImageId,
          after: changes.after.shareImageId,
        },
        {
          field: 'prelaunchEnabled',
          label: 'پیش‌معرفی',
          before: changes.before.prelaunchEnabled,
          after: changes.after.prelaunchEnabled,
        },
        {
          field: 'seoApprovedRevision',
          label: 'نسخهٔ تأییدشده برای ایندکس',
          before: changes.before.seoApprovedRevision,
          after: changes.after.seoApprovedRevision,
        },
      ],
    });
  }

  private async renamePublicFestivalPath(
    tx: Prisma.TransactionClient,
    saved: CampaignLanding,
    nextSlug: string,
  ) {
    const festival = { kind: 'FESTIVAL' } as const;
    const family =
      saved.seoMode === 'RECURRING'
        ? { slug: saved.slug, seoMode: 'RECURRING' as const, campaign: festival }
        : { slug: saved.slug, campaignId: saved.campaignId };
    const collision = await tx.campaignLanding.findFirst({
      where: { OR: [{ slug: nextSlug }, { slug: saved.slug, NOT: family }] },
      select: { campaignId: true },
    });
    if (collision) throw new ConflictException('This path belongs to another public page.');
    const previousAlias = await tx.seoRedirect.findUnique({
      where: { sourcePath: `/campaigns/${nextSlug}` },
    });
    if (
      previousAlias &&
      (previousAlias.entityType !== 'CAMPAIGN_LANDING' ||
        previousAlias.destinationPath !== `/campaigns/${saved.slug}`)
    )
      throw new ConflictException('This path is reserved by another redirect.');
    // Check the owner row against the version presented to the editor.
    const changed = await tx.campaignLanding.updateMany({
      where: { campaignId: saved.campaignId, slug: saved.slug, updatedAt: saved.updatedAt },
      data: { slug: nextSlug },
    });
    if (changed.count !== 1)
      throw new ConflictException('Reload the public page settings before saving.');
    await tx.campaignLanding.updateMany({ where: family, data: { slug: nextSlug } });
    await recordSeoSlugChange(tx, 'CAMPAIGN_LANDING', saved.campaignId, saved.slug, nextSlug);
  }

  async publicFestivalRedirect(slug: string, now = new Date()) {
    return this.db.$transaction(
      async (tx) => {
        const redirect = await tx.seoRedirect.findUnique({
          where: { sourcePath: `/campaigns/${slug}` },
          select: { entityType: true, destinationPath: true },
        });
        if (redirect?.entityType !== 'CAMPAIGN_LANDING')
          throw new NotFoundException('Festival redirect not found.');
        const next = redirect.destinationPath.slice('/campaigns/'.length);
        if (
          !festivalPublicSlug.test(next) ||
          redirect.destinationPath !== `/campaigns/${next}` ||
          next === slug
        )
          throw new NotFoundException('Festival redirect not found.');
        const { stored } = await this.selectPublicLanding(tx, next, now, false);
        if (stored?.campaign.kind !== 'FESTIVAL')
          throw new NotFoundException('Festival redirect not found.');
        return { destinationPath: redirect.destinationPath, permanent: true };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }

  private async publicSalesPage(
    tx: Prisma.TransactionClient,
    landing: CampaignLanding & { campaign: Campaign },
    page: number,
    selected: CampaignProductFilters,
  ): Promise<PublicCampaignLandingDto> {
    const campaign = landing.campaign;
    const [rule, placements] = await Promise.all([
      tx.campaignPromotion.findUnique({ where: { campaignId: campaign.id } }),
      tx.campaignPlacement.findMany({
        where: { campaignId: campaign.id },
        include: { media: true },
      }),
    ]);
    const scope = salesPageScope(campaign, rule);
    if (!scope || !rule) throw new NotFoundException('Campaign landing not found.');
    const { facets: _facets, ...products } = await readCampaignProducts(
      this.catalog,
      tx,
      scope.campaign,
      landing,
      page,
      productPageSize,
      selected,
      { candidateIds: scope.candidateIds },
    );
    if (page > 1 && page > products.totalPages)
      throw new NotFoundException('Collection page not found.');
    return {
      slug: landing.slug,
      title: landing.title,
      story: landing.story,
      seoMode: 'TEMPORARY',
      active: true,
      campaignId: campaign.id,
      endsAt: campaign.endsAt.toISOString(),
      salesOffer: {
        showCountdown: placements.some(({ slot }) => slot === 'COUNTDOWN'),
        conditions: catalogCampaignConditions(campaign, rule, scope.policy),
        minimumToman: rule.minSubtotalToman || null,
      },
      media: this.media(placements.find(({ slot }) => slot === 'HOME')?.media ?? null),
      ctaPath: '/products',
      ctaLabel: 'مشاهدهٔ محصولات فروشگاه',
      products,
    };
  }

  private async archivedLanding(tx: Prisma.TransactionClient, slug: string, now: Date) {
    const completed = await tx.campaignLanding.findMany({
      where: {
        slug,
        seoMode: 'RECURRING',
        campaign: {
          managementPurpose: null,
          OR: [
            {
              kind: 'FESTIVAL',
              OR: [
                { status: { in: ['ENDED', 'PAUSED'] } },
                { status: 'ACTIVE', endsAt: { lte: now } },
              ],
            },
            {
              kind: { not: 'FESTIVAL' },
              archivedAt: null,
              OR: [
                { status: 'ENDED' },
                { status: { in: ['ACTIVE', 'PAUSED'] }, endsAt: { lte: now } },
              ],
            },
          ],
          revisions: { some: { action: { in: publicationActions } } },
        },
      },
      include: {
        campaign: {
          include: {
            media: true,
            revisions: {
              where: {
                action: {
                  in: [...publicationActions, 'EDIT', 'CLASSIFY_FESTIVAL', 'LANDING_EDIT'],
                },
              },
              select: { action: true },
              orderBy: { version: 'desc' },
              take: 1,
            },
          },
        },
      },
      orderBy: publicOrder,
    });
    return (
      completed.find(
        ({ campaign, publication }) =>
          Boolean(readFestivalPublication(publication)) ||
          (publicationActions.includes(campaign.revisions[0]?.action ?? '') &&
            !campaign.archivedAt &&
            (campaign.status !== 'PAUSED' || campaign.endsAt <= now)),
      ) ?? null
    );
  }

  async placement(slot: CampaignBannerSlot, slug: string | undefined, now = new Date()) {
    if (this.config?.get<boolean>('CAMPAIGN_PROMOTIONS_ENABLED') === false) return null;
    return this.db.$transaction(
      async (tx) =>
        this.renderPlacement(tx, (await this.findPlacements(tx, [slot], slug, now)).get(slot)),
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead, timeout: 10_000 },
    );
  }

  async header(now = new Date()) {
    if (this.config?.get<boolean>('CAMPAIGN_PROMOTIONS_ENABLED') === false)
      return { navigation: null, countdown: null };
    return this.db.$transaction(
      async (tx) => {
        const selected = await this.findPlacements(tx, headerSlots, undefined, now);
        const navigation = await this.renderPlacement(tx, selected.get('NAVIGATION'));
        const countdown = await this.renderPlacement(tx, selected.get('COUNTDOWN'));
        return { navigation: navigation?.banner ?? null, countdown: countdown?.banner ?? null };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead, timeout: 10_000 },
    );
  }

  private async renderPlacement(
    tx: Prisma.TransactionClient,
    selected: PlacementSelection | undefined,
  ) {
    if (!selected) return null;
    const { stored, candidate, published, landing } = selected;
    const campaign = await this.publicPresentation(tx, stored.campaign, published);
    const ids = [candidate.mediaId, candidate.mobileMediaId, candidate.stillMediaId].filter(
      (id): id is string => Boolean(id),
    );
    const assets =
      published && ids.length
        ? await tx.media.findMany({ where: { id: { in: ids }, deletedAt: null } })
        : [];
    const byId = new Map(assets.map((asset) => [asset.id, asset]));
    const appearance = published
      ? {
          ...candidate,
          media: byId.get(candidate.mediaId ?? ''),
          mobileMedia: byId.get(candidate.mobileMediaId ?? ''),
          stillMedia: byId.get(candidate.stillMediaId ?? ''),
        }
      : candidate;
    return {
      priority: candidate.priority,
      startsAt: campaign.startsAt,
      campaignId: campaign.id,
      banner: {
        ...this.projectPlacement(
          campaign,
          landing,
          appearance,
          readFestivalDesign(landing.design)?.theme,
        ),
        ...(published ? { publicationVersion: published.version } : {}),
      },
    };
  }

  private async findPlacements(
    tx: Prisma.TransactionClient,
    slots: readonly [CampaignBannerSlot, ...CampaignBannerSlot[]],
    slug: string | undefined,
    now: Date,
  ) {
    const selected = new Map<CampaignBannerSlot, PlacementSelection>();
    const targetId = slug ? await this.resolveTarget(tx, slots[0], slug) : null;
    if (slug && !targetId) return selected;
    const matching = {
      slot: { in: [...slots] },
      OR: [{ targetId: null }, ...(targetId ? [{ targetId }] : [])],
      AND: [
        { OR: [{ startsAt: null }, { startsAt: { lte: now } }] },
        { OR: [{ endsAt: null }, { endsAt: { gt: now } }] },
      ],
    } satisfies Prisma.CampaignPlacementWhereInput;
    const landings = await tx.campaignLanding.findMany({
      where: {
        campaign: {
          ...activeWindow(now),
          ...(slots.includes('HOME_HERO') ? { kind: 'FESTIVAL' } : {}),
        },
        OR: [
          { publication: { not: Prisma.DbNull } },
          { campaign: { bannerEnabled: true }, placements: { some: matching } },
        ],
      },
      include: {
        campaign: { include: { media: true } },
        placements: { where: matching, include: placementMedia },
      },
    });
    const festivalId = landings.some(({ campaign }) => campaign.kind === 'FESTIVAL')
      ? await visibleFestivalId(tx, now)
      : undefined;
    const choices = landings
      .filter(
        ({ campaign, campaignId }) => campaign.kind !== 'FESTIVAL' || campaignId === festivalId,
      )
      .flatMap((landing) => {
        const published = activeFestivalPublication(landing.publication, landing.campaign.revision);
        if (!(published?.presentation.bannerEnabled ?? landing.campaign.bannerEnabled)) return [];
        const rows = published
          ? publicationPlacements(published).filter(
              (candidate) =>
                slots.includes(candidate.slot) &&
                (candidate.targetId === null || candidate.targetId === targetId) &&
                (candidate.startsAt === null || candidate.startsAt <= now) &&
                (candidate.endsAt === null || candidate.endsAt > now),
            )
          : landing.placements;
        return rows.map((candidate) => ({ landing, candidate, published }));
      })
      .sort(
        (a, b) =>
          b.candidate.priority - a.candidate.priority ||
          b.landing.campaign.startsAt.getTime() - a.landing.campaign.startsAt.getTime() ||
          a.landing.campaignId.localeCompare(b.landing.campaignId),
      );
    const available = new Map<string, boolean>();
    for (const { landing: stored, candidate, published } of choices) {
      if (selected.has(candidate.slot)) continue;
      const landing = { ...stored, ...published?.landing, slug: stored.slug };
      if (!available.has(landing.campaignId)) {
        const { total } = await this.publicCollection(tx, stored.campaign, landing, 1, 0);
        available.set(landing.campaignId, total > 0);
      }
      if (!available.get(landing.campaignId)) continue;
      selected.set(candidate.slot, { stored, candidate, published, landing });
      if (selected.size === slots.length) break;
    }
    return selected;
  }

  async operationsVisibility(
    tx: Prisma.TransactionClient,
    campaign: Campaign,
    stored: CampaignLanding,
    now: Date,
    includePlacements = true,
  ) {
    const selection = await this.selectPublicLanding(tx, stored.slug, now, false);
    const live = selection.live?.campaignId === campaign.id;
    const historical =
      !selection.live && !selection.prelaunch && selection.stored?.campaignId === campaign.id;
    const published = live
      ? activeFestivalPublication(stored.publication, campaign.revision)
      : readFestivalPublication(stored.publication);
    const previous = published
      ? null
      : await tx.campaignRevision.findFirst({
          where: { campaignId: campaign.id, action: { in: publicationActions } },
          orderBy: { version: 'desc' },
          select: { version: true },
        });
    const base = {
      version: published?.version ?? previous?.version ?? null,
      navigation: false,
      announcement: false,
    };
    if (!live) {
      return { ...base, publication: historical ? ('HISTORICAL' as const) : ('INACTIVE' as const) };
    }
    try {
      const landing = { ...stored, ...published?.landing, slug: stored.slug };
      const { total } = await this.readCollection(tx, campaign, landing, 1, 0);
      if (total === 0) return { ...base, publication: 'EMPTY' as const };
    } catch (error) {
      if (error instanceof BadRequestException) return { ...base, publication: 'UNKNOWN' as const };
      throw error;
    }

    if (!includePlacements) return { ...base, publication: 'LIVE' as const };
    const placements = await this.findPlacements(tx, headerSlots, undefined, now);
    return {
      ...base,
      publication: 'LIVE' as const,
      navigation: placements.get('NAVIGATION')?.stored.campaignId === campaign.id,
      announcement: placements.get('COUNTDOWN')?.stored.campaignId === campaign.id,
    };
  }

  private async publicPresentation(
    tx: Prisma.TransactionClient,
    campaign: Campaign & { media: Media | null },
    published: ReturnType<typeof readFestivalPublication>,
  ) {
    if (!published) return campaign;
    const { mediaId } = published.presentation;
    const media =
      mediaId === campaign.mediaId
        ? campaign.media
        : mediaId
          ? await tx.media.findFirst({ where: { id: mediaId, deletedAt: null } })
          : null;
    return { ...campaign, ...published.presentation, media };
  }

  private projectPlacement(
    campaign: Campaign & { media: Media | null },
    landing: Pick<CampaignLanding, 'slug' | 'title'>,
    candidate: PlacementAppearance,
    palette?: FestivalThemeDto,
  ): CampaignBannerDto {
    const endsAt =
      candidate.endsAt && candidate.endsAt < campaign.endsAt ? candidate.endsAt : campaign.endsAt;
    const saved = readCampaignPlacementDisplay(candidate.display);
    const theme = saved?.useTheme ? palette : undefined;
    const display = theme
      ? { ...saved, backgroundColor: theme.background, gradientColor: theme.gradient }
      : saved;
    const announcement = candidate.slot === 'COUNTDOWN';
    const canCustomizeCta =
      announcement || (candidate.slot !== 'NAVIGATION' && candidate.slot !== 'HOME');
    return {
      campaignId: campaign.id,
      name: campaign.kind === 'FESTIVAL' ? landing.title : campaign.name,
      message: display?.message ?? campaign.message,
      endsAt: endsAt.toISOString(),
      ...(announcement ? { countdownEndsAt: campaign.endsAt.toISOString() } : {}),
      ctaPath:
        display?.showCta === false
          ? null
          : campaign.kind === 'FESTIVAL'
            ? campaignLandingPath(landing.slug)
            : (canCustomizeCta && display?.ctaPath) ||
              (announcement && campaign.ctaPath) ||
              campaignLandingPath(landing.slug),
      ctaLabel:
        display?.showCta === false
          ? null
          : (canCustomizeCta && display?.ctaLabel) ||
            (announcement && campaign.ctaLabel) ||
            'دیدن مجموعه',
      media:
        candidate.slot === 'NAVIGATION'
          ? null
          : (this.media(candidate.media ?? null) ?? this.media(campaign.media)),
      mobileMedia: this.media(candidate.mobileMedia ?? null),
      stillMedia: this.media(candidate.stillMedia ?? null),
      desktopHeight: candidate.desktopHeight,
      mobileHeight: candidate.mobileHeight,
      textColor: theme?.foreground ?? candidate.textColor,
      navigationEffect: candidate.navigationEffect,
      ...(display ? { display } : {}),
    };
  }

  async sitemap(now = new Date()): Promise<CampaignSitemapDto> {
    return this.db.$transaction(
      async (tx) => {
        const activeFestival = await visibleFestivalId(tx, now);
        const landings = await tx.campaignLanding.findMany({
          where: {
            seoMode: 'RECURRING',
            campaign: {
              ...activeWindow(now),
              ...excludeOtherFestivals(activeFestival),
            },
          },
          include: { campaign: true },
          orderBy: publicOrder,
        });
        const entries: CampaignSitemapDto['entries'] = [];
        for (const landing of landings) {
          if (entries.some(({ slug }) => slug === landing.slug)) continue;
          const { campaign } = landing;
          const festival = campaign.kind === 'FESTIVAL';
          const publication = festival
            ? activeFestivalPublication(landing.publication, campaign.revision)
            : null;
          if (
            festival &&
            (!publication ||
              !this.festivalIndexable({ ...landing, ...publication.landing }, campaign, true, 1))
          )
            continue;
          const { total } = await this.publicCollection(
            tx,
            campaign,
            { ...landing, ...publication?.landing },
            1,
            0,
          );
          if (total > 0) {
            const latest =
              landing.updatedAt > landing.campaign.updatedAt
                ? landing.updatedAt
                : landing.campaign.updatedAt;
            entries.push({ slug: landing.slug, updatedAt: latest.toISOString() });
          }
        }
        return { entries };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead, timeout: 10_000 },
    );
  }

  private assertLandingKind({
    kind,
    managementPurpose,
  }: Pick<Campaign, 'kind' | 'managementPurpose'>) {
    if (kind === 'MARKETING') {
      throw new BadRequestException('Marketing campaigns do not have a landing.');
    }
    if (managementPurpose === 'SALES') {
      throw new BadRequestException('Sales offers do not have a landing.');
    }
  }

  private async prepare(
    tx: Prisma.TransactionClient,
    campaign: Campaign,
    input: CampaignLandingDraftDto,
  ) {
    const { slug, seoMode, title, story, collectionMode, filters, manualProductSlugs } = input;
    if (
      collectionMode === 'MANUAL' ? manualProductSlugs.length === 0 : manualProductSlugs.length > 0
    ) {
      throw new BadRequestException('Choose filtered collection or enter its manual products.');
    }
    const products = await tx.product.findMany({
      where: { slug: { in: manualProductSlugs }, status: 'ACTIVE', deletedAt: null },
      select: { id: true, slug: true, categories: { select: { categoryId: true } } },
    });
    if (
      products.length !== manualProductSlugs.length ||
      products.some(
        (product) =>
          !campaign.allProducts &&
          !campaign.productIds.includes(product.id) &&
          !product.categories.some(({ categoryId }) => campaign.categoryIds.includes(categoryId)),
      )
    ) {
      throw new BadRequestException('Select published products within the campaign scope.');
    }
    const idsBySlug = new Map(products.map((product) => [product.slug, product.id] as const));
    const placements = [];
    for (const inputPlacement of input.placements) {
      const { slot, priority } = inputPlacement;
      try {
        if (slot === 'HOME_HERO' && campaign.kind !== 'FESTIVAL')
          throw new BadRequestException('The main homepage slide belongs to a festival.');
        const targetSlug = inputPlacement.targetSlug?.trim();
        if (slot !== 'CATEGORY' && slot !== 'PRODUCT' && targetSlug)
          throw new BadRequestException('This placement does not take a target.');
        const targetId = await this.resolveTarget(tx, slot, targetSlug);
        if (targetSlug && !targetId)
          throw new BadRequestException('Select a published banner target.');
        const placement = {
          slot,
          priority,
          targetId,
          ...(await validateCampaignPlacementAppearance(tx, slot, inputPlacement.appearance)),
          startsAt: inputPlacement.startsTehran
            ? parseTehranDate(inputPlacement.startsTehran)
            : null,
          endsAt: inputPlacement.endsTehran ? parseTehranDate(inputPlacement.endsTehran) : null,
        };
        this.checkWindow(campaign, placement);
        placements.push(placement);
      } catch (error) {
        if (error instanceof BadRequestException) {
          throw new DetailedBadRequest(error.message, { placementSlot: slot });
        }
        throw error;
      }
    }
    const storedFilters = {
      ...(collectionMode === 'FILTERED'
        ? {
            categories: filters.categories ?? [],
            brands: filters.brands ?? [],
            ...(filters.minPriceToman != null ? { minPriceToman: filters.minPriceToman } : {}),
            ...(filters.maxPriceToman != null ? { maxPriceToman: filters.maxPriceToman } : {}),
            attributes: (filters.attributes ?? []).map(({ code, values, min, max }) => ({
              code,
              ...(values?.length ? { values } : {}),
              ...(min != null ? { min } : {}),
              ...(max != null ? { max } : {}),
            })),
            ...(filters.sort ? { sort: filters.sort } : {}),
          }
        : {}),
      minimumQuantity: filters.minimumQuantity ?? 1,
    };
    const saved =
      campaign.activityVersion === 2 && campaign.kind === 'FESTIVAL' && !input.festivalMembership
        ? await tx.campaignLanding.findUnique({
            where: { campaignId: campaign.id },
            select: { filters: true },
          })
        : null;
    const membership = input.festivalMembership
      ? await prepareFestivalMembership(tx, campaign, input.festivalMembership, storedFilters)
      : saved && storedFestivalMembership(saved.filters);
    return {
      slug,
      seoMode,
      title,
      story,
      collectionMode,
      filters: {
        ...storedFilters,
        ...(membership ? { festivalMembership: festivalMembershipJson(membership) } : {}),
      } satisfies Prisma.InputJsonObject,
      manualProductIds: manualProductSlugs.map((key) => idsBySlug.get(key)!),
      placements,
    };
  }

  private readCollection(
    tx: Prisma.TransactionClient,
    campaign: Campaign,
    landing: Pick<CampaignLanding, 'collectionMode' | 'manualProductIds'> & {
      filters: Prisma.JsonValue | Prisma.InputJsonObject;
    },
    page: number,
    pageSize: number,
    selected: CampaignProductFilters = {},
    includeFilterOptions = false,
  ) {
    return readCampaignProducts(this.catalog, tx, campaign, landing, page, pageSize, selected, {
      includeFilterOptions,
    });
  }

  private async publicCollection(
    tx: Prisma.TransactionClient,
    campaign: Campaign,
    landing: CampaignLanding,
    page: number,
    pageSize = productPageSize,
    selected: CampaignProductFilters = {},
    includeFilterOptions = false,
  ) {
    try {
      return await this.readCollection(
        tx,
        campaign,
        landing,
        page,
        pageSize,
        selected,
        includeFilterOptions,
      );
    } catch (error) {
      if (error instanceof BadRequestException) return emptyProducts;
      throw error;
    }
  }

  private async resolveTarget(
    tx: Prisma.TransactionClient,
    slot: CampaignBannerSlot,
    slug?: string,
  ) {
    if (!slug || (slot !== 'CATEGORY' && slot !== 'PRODUCT')) return null;
    const record =
      slot === 'CATEGORY'
        ? await tx.category.findFirst({
            where: { slug, isActive: true, deletedAt: null },
            select: { id: true },
          })
        : await tx.product.findFirst({
            where: { slug, status: 'ACTIVE', deletedAt: null },
            select: { id: true },
          });
    return record?.id ?? null;
  }

  private checkWindow(
    campaign: Campaign,
    placement: { startsAt: Date | null; endsAt: Date | null },
  ) {
    const startsAt = placement.startsAt ?? campaign.startsAt;
    const endsAt = placement.endsAt ?? campaign.endsAt;
    if (startsAt < campaign.startsAt || endsAt > campaign.endsAt || startsAt >= endsAt) {
      throw new BadRequestException('Banner times must be within the campaign window.');
    }
  }

  private async lockPath(tx: Prisma.TransactionClient, slug: string) {
    await lockCampaignLandingPath(tx, slug);
  }

  private media(media: Media | null) {
    return media && !media.deletedAt
      ? {
          id: media.id,
          mimeType: media.mimeType,
          url: this.mediaUrls.resolve(media.storageKey),
          altText: media.altText,
        }
      : null;
  }
}
