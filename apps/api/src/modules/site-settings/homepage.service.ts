import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';

import { HomepageHeroPlacement, ProductStatus } from '../../generated/prisma/enums';
import { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import { CatalogService } from '../catalog/catalog.service';
import { PublicMediaUrlService } from '../catalog/public-media-url.service';
import { GuideService } from '../guide/guide.service';
import { AdminHomepageDto } from './dto/admin-homepage.dto';
import {
  PublicHomepageDto,
  PublicHomepageGiftFinderDto,
  PublicHomepageHeroSlideDto,
} from './dto/public-homepage.dto';
import { GiftFinderSettingsService } from './gift-finder-settings.service';
import {
  UpdateHomepageDto,
  UpdateHomepageGiftFinderDto,
  UpdateHomepageHeroSlideDto,
  UpdateHomepageGuideArticlesDto,
} from './dto/update-homepage.dto';

const SITE_SETTINGS_ID = 'site';
const defaultGiftFinderIntro: UpdateHomepageGiftFinderDto = {
  enabled: true,
  eyebrow: 'راهنمای انتخاب هدیه',
  title: 'برای آدم‌های خاص، هدیه‌ای خاص',
  description: 'با چند انتخاب ساده، هدیه‌ای متناسب با مناسبت، سلیقه و بودجه‌تان پیدا کنید.',
  actionLabel: 'پیدا کردن هدیه مناسب',
  note: '۳ مرحله ساده، بدون نیاز به ثبت‌نام',
};

function giftFinderIntroOf(value?: Prisma.JsonValue): UpdateHomepageGiftFinderDto {
  return (value as UpdateHomepageGiftFinderDto | null | undefined) ?? defaultGiftFinderIntro;
}

function guideSettings(value?: Prisma.JsonValue): UpdateHomepageGuideArticlesDto {
  const section = value as UpdateHomepageGuideArticlesDto | null | undefined;
  return section ?? { enabled: false, mode: 'LATEST', articleIds: [] };
}

function nullableText(value: string | null | undefined): string | null {
  return value?.trim() || null;
}

function hasDuplicates(values: string[]): boolean {
  return new Set(values).size !== values.length;
}

@Injectable()
export class HomepageService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly catalogService: CatalogService,
    private readonly publicMediaUrlService: PublicMediaUrlService,
    private readonly giftFinderSettings: GiftFinderSettingsService,
    private readonly guide: GuideService,
  ) {}

  async getPublicHomepage(): Promise<PublicHomepageDto> {
    const settingsQuery = this.prisma.siteSettings
      .findUnique({
        where: { id: SITE_SETTINGS_ID },
        select: {
          manufacturerCountriesEnabled: true,
          homepageGiftFinder: true,
          homepageGuideArticles: true,
          giftFinderConfiguration: true,
        },
      })
      .then(async (settings) => ({
        settings,
        giftFinderIntro: await this.getPublicGiftFinderIntro(
          settings?.homepageGiftFinder,
          settings?.giftFinderConfiguration,
        ),
      }));
    const [
      heroSlides,
      categorySelections,
      popularSelections,
      brandSelections,
      manufacturerCountrySelections,
      newProducts,
      brands,
      { settings, giftFinderIntro },
    ] = await Promise.all([
      this.prisma.homepageHeroSlide.findMany({
        where: { isActive: true },
        orderBy: [{ placement: 'asc' }, { sortOrder: 'asc' }, { id: 'asc' }],
        include: { media: true, mobileMedia: true },
      }),
      this.prisma.homepageFeaturedCategory.findMany({
        where: {
          category: { isActive: true, deletedAt: null },
        },
        orderBy: { priority: 'asc' },
        select: { priority: true, categoryId: true },
      }),
      this.prisma.homepagePopularProduct.findMany({
        where: {
          product: { status: ProductStatus.ACTIVE, deletedAt: null },
        },
        orderBy: { priority: 'asc' },
        select: { product: { select: { slug: true } } },
      }),
      this.prisma.homepageFeaturedBrand.findMany({
        where: {
          brand: { isActive: true, deletedAt: null },
        },
        orderBy: { priority: 'asc' },
        select: { brandId: true },
      }),
      this.prisma.homepageManufacturerCountry.findMany({
        where: { country: { isActive: true, deletedAt: null } },
        orderBy: { priority: 'asc' },
        select: {
          priority: true,
          country: {
            select: {
              id: true,
              name: true,
              slug: true,
              isoCode: true,
              image: {
                select: {
                  storageKey: true,
                  mimeType: true,
                  altText: true,
                  width: true,
                  height: true,
                  deletedAt: true,
                },
              },
            },
          },
        },
      }),
      this.catalogService.listPublicProducts({ page: 1, pageSize: 4 }),
      this.catalogService.listPublicBrands(),
      settingsQuery,
    ]);

    const [categories, popularProducts] = await Promise.all([
      this.catalogService.listPublicCategories(),
      Promise.all(
        popularSelections.map(({ product }) => this.getPublicProductSummary(product.slug)),
      ),
    ]);
    const categoryById = new Map(categories.map((category) => [category.id, category] as const));
    const brandById = new Map(brands.map((brand) => [brand.id, brand] as const));
    const primaryHeroSlides = heroSlides
      .filter(({ placement }) => placement === HomepageHeroPlacement.PRIMARY)
      .flatMap((slide) => {
        const projected = this.projectPublicHeroSlide(slide);
        return projected ? [projected] : [];
      });
    const secondaryHeroRecord = heroSlides.find(
      ({ placement }) => placement === HomepageHeroPlacement.SECONDARY,
    );
    const manufacturerCountriesEnabled = Boolean(
      settings?.manufacturerCountriesEnabled && manufacturerCountrySelections.length >= 4,
    );

    const guideSection = guideSettings(settings?.homepageGuideArticles);
    const guideArticles = guideSection.enabled
      ? await this.guide.listHomepageArticles(
          guideSection.mode === 'MANUAL' ? guideSection.articleIds : undefined,
        )
      : [];

    return {
      guideArticles,
      giftFinderIntro,
      primaryHeroSlides,
      secondaryHero: secondaryHeroRecord ? this.projectPublicHeroSlide(secondaryHeroRecord) : null,
      newProducts: newProducts.items,
      featuredCategories: categorySelections.flatMap(({ categoryId, priority }) => {
        const category = categoryById.get(categoryId);
        return category ? [{ ...category, priority }] : [];
      }),
      popularProducts,
      featuredBrands: brandSelections.flatMap(({ brandId }) => {
        const brand = brandById.get(brandId);
        return brand ? [brand] : [];
      }),
      manufacturerCountriesEnabled,
      manufacturerCountries: manufacturerCountriesEnabled
        ? manufacturerCountrySelections.map(({ country, priority }) => ({
            id: country.id,
            name: country.name,
            slug: country.slug,
            isoCode: country.isoCode,
            priority,
            image:
              country.image && !country.image.deletedAt
                ? {
                    url: this.publicMediaUrlService.resolve(country.image.storageKey),
                    mimeType: country.image.mimeType,
                    altText: country.image.altText,
                    width: country.image.width,
                    height: country.image.height,
                  }
                : null,
          }))
        : [],
    };
  }

  private async getPublicGiftFinderIntro(
    value?: Prisma.JsonValue,
    configuration?: Prisma.JsonValue,
  ): Promise<PublicHomepageGiftFinderDto | null> {
    const intro = giftFinderIntroOf(value);
    if (!intro.enabled || (configuration as { enabled?: boolean } | null)?.enabled === false)
      return null;
    const [content, presets] = await Promise.all([
      this.projectGiftFinderIntro(intro),
      this.giftFinderSettings.getHomepagePresets(configuration).catch(() => []),
    ]);
    const { desktopMedia, mobileMedia, ...copy } = content;
    const withoutMediaId = (media: typeof desktopMedia) => {
      if (!media) return null;
      const { id: _id, ...publicMedia } = media;
      return publicMedia;
    };
    return {
      ...copy,
      presets,
      desktopMedia: withoutMediaId(desktopMedia),
      mobileMedia: withoutMediaId(mobileMedia),
    };
  }

  async getAdminHomepage(): Promise<AdminHomepageDto> {
    const [slides, categories, products, brands, manufacturerCountries, settings] =
      await Promise.all([
        this.prisma.homepageHeroSlide.findMany({
          orderBy: [{ placement: 'asc' }, { sortOrder: 'asc' }, { id: 'asc' }],
          include: { media: true, mobileMedia: true },
        }),
        this.prisma.homepageFeaturedCategory.findMany({ orderBy: { priority: 'asc' } }),
        this.prisma.homepagePopularProduct.findMany({ orderBy: { priority: 'asc' } }),
        this.prisma.homepageFeaturedBrand.findMany({ orderBy: { priority: 'asc' } }),
        this.prisma.homepageManufacturerCountry.findMany({ orderBy: { priority: 'asc' } }),
        this.prisma.siteSettings.findUnique({
          where: { id: SITE_SETTINGS_ID },
          select: {
            manufacturerCountriesEnabled: true,
            updatedAt: true,
            homepageGiftFinder: true,
            homepageGuideArticles: true,
          },
        }),
      ]);

    const projectSlide = (slide: (typeof slides)[number]) => ({
      id: slide.id,
      mediaId: slide.mediaId,
      media: {
        id: slide.media.id,
        url: slide.media.deletedAt
          ? null
          : this.publicMediaUrlService.resolve(slide.media.storageKey),
        mimeType: slide.media.mimeType,
        altText: slide.media.altText,
      },
      mobileMediaId: slide.mobileMediaId,
      mobileMedia: slide.mobileMedia
        ? {
            id: slide.mobileMedia.id,
            url: slide.mobileMedia.deletedAt
              ? null
              : this.publicMediaUrlService.resolve(slide.mobileMedia.storageKey),
            mimeType: slide.mobileMedia.mimeType,
            altText: slide.mobileMedia.altText,
          }
        : null,
      title: slide.title,
      subtitle: slide.subtitle,
      actionLabel: slide.actionLabel,
      actionHref: slide.actionHref,
      contentColor: slide.contentColor,
      sortOrder: slide.sortOrder,
      isActive: slide.isActive,
    });

    const guideSection = guideSettings(settings?.homepageGuideArticles);
    const selectedArticles = guideSection.articleIds.length
      ? await this.guide.listHomepageArticles(guideSection.articleIds)
      : [];

    return {
      guideArticles: {
        ...guideSection,
        selectedArticles: selectedArticles.map(({ id, title }) => ({ id, title })),
      },
      giftFinderIntro: await this.projectGiftFinderIntro(
        giftFinderIntroOf(settings?.homepageGiftFinder),
        true,
      ),
      primaryHeroSlides: slides
        .filter(({ placement }) => placement === HomepageHeroPlacement.PRIMARY)
        .map(projectSlide),
      secondaryHero: slides.find(({ placement }) => placement === HomepageHeroPlacement.SECONDARY)
        ? projectSlide(
            slides.find(({ placement }) => placement === HomepageHeroPlacement.SECONDARY)!,
          )
        : null,
      featuredCategories: categories.map(({ categoryId, priority }) => ({
        id: categoryId,
        priority,
      })),
      popularProducts: products.map(({ productId, priority }) => ({
        id: productId,
        priority,
      })),
      featuredBrands: brands.map(({ brandId, priority }) => ({
        id: brandId,
        priority,
      })),
      manufacturerCountriesEnabled: settings?.manufacturerCountriesEnabled ?? false,
      manufacturerCountries: manufacturerCountries.map(({ countryId, priority }) => ({
        id: countryId,
        priority,
      })),
      updatedAt: settings?.updatedAt.toISOString() ?? null,
    };
  }

  async updateHomepage(dto: UpdateHomepageDto, actorUserId: string): Promise<AdminHomepageDto> {
    this.validateUniqueSelections(dto);
    if (dto.manufacturerCountryIds.length > 8) {
      throw new BadRequestException(
        'Homepage manufacturer countries cannot contain more than eight countries.',
      );
    }
    if (dto.manufacturerCountriesEnabled && dto.manufacturerCountryIds.length < 4) {
      throw new BadRequestException(
        'An enabled manufacturer countries section requires between four and eight countries.',
      );
    }
    const slides = [
      ...dto.primaryHeroSlides.map((slide, index) => ({
        ...this.normalizeSlide(slide),
        placement: HomepageHeroPlacement.PRIMARY,
        sortOrder: index + 1,
      })),
      ...(dto.secondaryHero
        ? [
            {
              ...this.normalizeSlide(dto.secondaryHero),
              placement: HomepageHeroPlacement.SECONDARY,
              sortOrder: 1,
            },
          ]
        : []),
    ];

    await Promise.all([
      this.validateHeroMedia(
        slides.flatMap(({ mediaId, mobileMediaId }) => [mediaId, mobileMediaId]),
      ),
      this.validateCategories(dto.categoryIds),
      this.validateProducts(dto.popularProductIds),
      this.validateBrands(dto.featuredBrandIds),
      this.validateCountries(dto.manufacturerCountryIds),
    ]);

    const giftFinderIntro = dto.giftFinderIntro
      ? {
          ...dto.giftFinderIntro,
          title: dto.giftFinderIntro.title.trim(),
          description: dto.giftFinderIntro.description.trim(),
          actionLabel: dto.giftFinderIntro.actionLabel.trim(),
          eyebrow: nullableText(dto.giftFinderIntro.eyebrow),
          note: nullableText(dto.giftFinderIntro.note),
          desktopMediaId: dto.giftFinderIntro.desktopMediaId?.toLowerCase() ?? null,
          mobileMediaId: dto.giftFinderIntro.mobileMediaId?.toLowerCase() ?? null,
        }
      : dto.giftFinderIntro;
    const giftFinderUpdate =
      giftFinderIntro === undefined ? {} : { homepageGiftFinder: giftFinderIntro ?? Prisma.DbNull };

    const guideUpdate = dto.guideArticles && {
      enabled: dto.guideArticles.enabled,
      mode: dto.guideArticles.mode,
      articleIds: dto.guideArticles.articleIds.map((id) => id.toLowerCase()),
    };
    if (guideUpdate && hasDuplicates(guideUpdate.articleIds)) {
      throw new BadRequestException('هر مقاله فقط یک بار در صفحهٔ اصلی انتخاب می‌شود.');
    }
    if (guideUpdate?.articleIds.length) {
      const current = await this.prisma.siteSettings.findUnique({
        where: { id: SITE_SETTINGS_ID },
        select: { homepageGuideArticles: true },
      });
      const previous = guideSettings(current?.homepageGuideArticles);
      const added = guideUpdate.articleIds.filter((id) => !previous.articleIds.includes(id));
      if (added.length && (await this.guide.listHomepageArticles(added)).length !== added.length) {
        throw new BadRequestException('برای صفحهٔ اصلی فقط مقالهٔ منتشرشده انتخاب کنید.');
      }
    }
    const homepageGuideUpdate = guideUpdate ? { homepageGuideArticles: guideUpdate } : {};
    await this.prisma.$transaction(async (transaction) => {
      const imageIds = [
        ...new Set(
          [giftFinderIntro?.desktopMediaId, giftFinderIntro?.mobileMediaId].filter(
            (id): id is string => Boolean(id),
          ),
        ),
      ];
      if (imageIds.length) {
        const media = await transaction.$queryRaw<{ id: string }[]>(Prisma.sql`
          SELECT id FROM "media"
          WHERE id IN (${Prisma.join(imageIds.map((id) => Prisma.sql`${id}::uuid`))})
            AND "deletedAt" IS NULL AND "mimeType" IN ('image/jpeg', 'image/png', 'image/webp', 'image/avif')
          ORDER BY id FOR UPDATE
        `);
        if (media.length !== imageIds.length)
          throw new NotFoundException('One or more gift finder images were not found.');
      }
      await transaction.homepageHeroSlide.deleteMany();
      await transaction.homepageFeaturedCategory.deleteMany();
      await transaction.homepagePopularProduct.deleteMany();
      await transaction.homepageFeaturedBrand.deleteMany();
      await transaction.homepageManufacturerCountry.deleteMany();

      if (slides.length > 0) {
        await transaction.homepageHeroSlide.createMany({ data: slides });
      }

      if (dto.categoryIds.length > 0) {
        await transaction.homepageFeaturedCategory.createMany({
          data: dto.categoryIds.map((categoryId, index) => ({
            categoryId,
            priority: index + 1,
          })),
        });
      }

      if (dto.popularProductIds.length > 0) {
        await transaction.homepagePopularProduct.createMany({
          data: dto.popularProductIds.map((productId, index) => ({
            productId,
            priority: index + 1,
          })),
        });
      }

      if (dto.featuredBrandIds.length > 0) {
        await transaction.homepageFeaturedBrand.createMany({
          data: dto.featuredBrandIds.map((brandId, index) => ({
            brandId,
            priority: index + 1,
          })),
        });
      }

      if (dto.manufacturerCountryIds.length > 0) {
        await transaction.homepageManufacturerCountry.createMany({
          data: dto.manufacturerCountryIds.map((countryId, index) => ({
            countryId,
            priority: index + 1,
          })),
        });
      }

      await transaction.siteSettings.upsert({
        where: { id: SITE_SETTINGS_ID },
        create: {
          id: SITE_SETTINGS_ID,
          ...giftFinderUpdate,
          ...homepageGuideUpdate,
          manufacturerCountriesEnabled: dto.manufacturerCountriesEnabled,
          updatedByUserId: actorUserId,
        },
        update: {
          ...giftFinderUpdate,
          ...homepageGuideUpdate,
          manufacturerCountriesEnabled: dto.manufacturerCountriesEnabled,
          updatedByUserId: actorUserId,
        },
      });
    });

    return this.getAdminHomepage();
  }

  private async projectGiftFinderIntro(intro: UpdateHomepageGiftFinderDto, admin = false) {
    const { desktopMediaId, mobileMediaId, ...copy } = intro;
    const ids = [
      ...new Set([desktopMediaId, mobileMediaId].filter((id): id is string => Boolean(id))),
    ];
    const images = ids.length
      ? await this.prisma.media.findMany({
          where: { id: { in: ids }, deletedAt: null, mimeType: { startsWith: 'image/' } },
          select: {
            id: true,
            storageKey: true,
            mimeType: true,
            altText: true,
            width: true,
            height: true,
          },
        })
      : [];
    const project = (id?: string | null) => {
      const image = images.find((media) => media.id === id);
      if (!image) return null;
      return {
        id: image.id,
        url: this.publicMediaUrlService.resolve(image.storageKey),
        mimeType: image.mimeType,
        altText: image.altText,
        width: image.width,
        height: image.height,
      };
    };
    return {
      ...copy,
      ...(admin && { desktopMediaId, mobileMediaId }),
      desktopMedia: project(desktopMediaId),
      mobileMedia: project(mobileMediaId),
    };
  }

  private normalizeSlide(slide: UpdateHomepageHeroSlideDto) {
    const actionLabel = nullableText(slide.actionLabel);
    const actionHref = nullableText(slide.actionHref);

    if (Boolean(actionLabel) !== Boolean(actionHref)) {
      throw new BadRequestException('Hero action label and link must be provided together.');
    }

    if (actionHref && !this.isAllowedActionHref(actionHref)) {
      throw new BadRequestException('Hero action link must be an internal path or an HTTP URL.');
    }

    return {
      mediaId: slide.mediaId,
      mobileMediaId: slide.mobileMediaId,
      title: nullableText(slide.title),
      subtitle: nullableText(slide.subtitle),
      actionLabel,
      actionHref,
      contentColor: slide.contentColor.toUpperCase(),
      isActive: slide.isActive ?? true,
    };
  }

  private async getPublicProductSummary(slug: string) {
    const product = await this.catalogService.getPublicProduct(slug);

    return {
      id: product.id,
      name: product.name,
      slug: product.slug,
      shortDescription: product.shortDescription,
      salePriceToman: product.salePriceToman,
      compareAtPriceToman: product.compareAtPriceToman,
      campaignOffer: product.campaignOffer,
      ...('campaignQuota' in product && product.campaignQuota
        ? { campaignQuota: product.campaignQuota }
        : {}),
      sizeMode: product.sizeMode,
      brand: product.brand,
      categories: product.categories,
      primaryMedia: product.primaryMedia,
      availableQuantity: product.availableQuantity,
      isAvailable: product.isAvailable,
    };
  }

  private validateUniqueSelections(dto: UpdateHomepageDto): void {
    if (hasDuplicates(dto.categoryIds)) {
      throw new BadRequestException('Homepage categories must be unique.');
    }

    if (hasDuplicates(dto.popularProductIds)) {
      throw new BadRequestException('Homepage popular products must be unique.');
    }

    if (hasDuplicates(dto.featuredBrandIds)) {
      throw new BadRequestException('Homepage featured brands must be unique.');
    }

    if (hasDuplicates(dto.manufacturerCountryIds)) {
      throw new BadRequestException('Homepage manufacturer countries must be unique.');
    }
  }

  private async validateHeroMedia(mediaIds: string[]): Promise<void> {
    const uniqueMediaIds = [...new Set(mediaIds)];
    if (uniqueMediaIds.length === 0) return;

    const media = await this.prisma.media.findMany({
      where: { id: { in: uniqueMediaIds }, deletedAt: null, mimeType: { startsWith: 'image/' } },
      select: { id: true },
    });

    if (media.length !== uniqueMediaIds.length) {
      throw new NotFoundException('One or more homepage hero images were not found.');
    }
  }

  private async validateCategories(categoryIds: string[]): Promise<void> {
    if (categoryIds.length === 0) return;

    const categories = await this.prisma.category.findMany({
      where: { id: { in: categoryIds }, isActive: true, deletedAt: null },
      select: { id: true },
    });

    if (categories.length !== categoryIds.length) {
      throw new NotFoundException('One or more homepage categories were not found.');
    }
  }

  private async validateProducts(productIds: string[]): Promise<void> {
    if (productIds.length === 0) return;

    const products = await this.prisma.product.findMany({
      where: { id: { in: productIds }, status: ProductStatus.ACTIVE, deletedAt: null },
      select: { id: true },
    });

    if (products.length !== productIds.length) {
      throw new NotFoundException('One or more homepage products were not found.');
    }
  }

  private async validateBrands(brandIds: string[]): Promise<void> {
    if (brandIds.length === 0) return;

    const brands = await this.prisma.brand.findMany({
      where: { id: { in: brandIds }, isActive: true, deletedAt: null },
      select: { id: true },
    });

    if (brands.length !== brandIds.length) {
      throw new NotFoundException('One or more homepage brands were not found.');
    }
  }

  private async validateCountries(countryIds: string[]): Promise<void> {
    if (countryIds.length === 0) return;

    const countries = await this.prisma.country.findMany({
      where: { id: { in: countryIds }, isActive: true, deletedAt: null },
      select: { id: true },
    });

    if (countries.length !== countryIds.length) {
      throw new NotFoundException('One or more homepage manufacturer countries were not found.');
    }
  }

  private isAllowedActionHref(href: string): boolean {
    if (href.startsWith('/') && !href.startsWith('//')) return true;

    try {
      const url = new URL(href);
      return url.protocol === 'http:' || url.protocol === 'https:';
    } catch {
      return false;
    }
  }

  private projectPublicHeroSlide(slide: {
    title: string | null;
    subtitle: string | null;
    actionLabel: string | null;
    actionHref: string | null;
    contentColor: string;
    media: {
      storageKey: string;
      mimeType: string;
      altText: string | null;
      width: number | null;
      height: number | null;
      deletedAt: Date | null;
    };
    mobileMedia: {
      storageKey: string;
      mimeType: string;
      altText: string | null;
      width: number | null;
      height: number | null;
      deletedAt: Date | null;
    } | null;
  }): PublicHomepageHeroSlideDto | null {
    if (slide.media.deletedAt || !slide.media.mimeType.startsWith('image/')) return null;

    return {
      title: slide.title,
      subtitle: slide.subtitle,
      actionLabel: slide.actionLabel,
      actionHref: slide.actionHref,
      contentColor: slide.contentColor,
      media: {
        url: this.publicMediaUrlService.resolve(slide.media.storageKey),
        mimeType: slide.media.mimeType,
        altText: slide.media.altText,
        width: slide.media.width,
        height: slide.media.height,
      },
      mobileMedia:
        slide.mobileMedia &&
        !slide.mobileMedia.deletedAt &&
        slide.mobileMedia.mimeType.startsWith('image/')
          ? {
              url: this.publicMediaUrlService.resolve(slide.mobileMedia.storageKey),
              mimeType: slide.mobileMedia.mimeType,
              altText: slide.mobileMedia.altText,
              width: slide.mobileMedia.width,
              height: slide.mobileMedia.height,
            }
          : null,
    };
  }
}
