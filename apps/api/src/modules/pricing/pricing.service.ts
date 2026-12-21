import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client';
import { ProductStatus } from '../../generated/prisma/enums';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import { attachHumanAuditEvent, sanitizeAuditText } from '../audit/audit-event';
import {
  activePublicationBaseline,
  preventPublicationRegression,
} from '../catalog/catalog-publication';
import { isSaatYekSource } from '../supplier-imports/supplier-source-policy';
import {
  campaignBasePriceSelect,
  effectiveCampaignPrice,
  hasValidCampaignBase,
} from './campaign-base-price';
import type {
  CampaignBasePriceRowDto,
  ProductCampaignBasePricesDto,
  SetCampaignBasePriceDto,
} from './dto/campaign-base-price.dto';
import { CreateSupplierSourceDto } from './dto/create-supplier-source.dto';
import { CreateSupplierDto } from './dto/create-supplier.dto';
import { SetProductSupplierDto } from './dto/set-product-supplier.dto';
import { SetSalePriceDto } from './dto/set-sale-price.dto';
import { UpdateSupplierDto } from './dto/update-supplier.dto';
import { UpdateSupplierSourceDto } from './dto/update-supplier-source.dto';
import type { BulkProductSupplierDto } from './dto/product-sourcing.dto';
import type { SupplierProfileDto } from './dto/supplier-profile.dto';
import {
  lockActiveSuppliers,
  lockSourcingProducts,
  writeProductSupplier,
} from './product-sourcing';
import { recordProductPriceHistory } from './product-price-history';

function supplierProfile(dto: SupplierProfileDto) {
  return {
    city: dto.city === undefined ? undefined : dto.city?.trim() || null,
    address: dto.address === undefined ? undefined : dto.address?.trim() || null,
    website: dto.website,
    preparationDays: dto.preparationDays,
    workingDays: dto.workingDays ?? undefined,
    pausedUntil: dto.pausedUntil ? new Date(dto.pausedUntil) : dto.pausedUntil,
  };
}

@Injectable()
export class PricingService {
  constructor(private readonly prisma: PrismaService) {}

  async createSupplier(dto: CreateSupplierDto) {
    const code = dto.code?.trim().toUpperCase() ?? `SUP-${randomUUID().toUpperCase()}`;
    const name = dto.name.trim();
    if (!code || !name) throw new BadRequestException('Supplier code and name are required.');
    try {
      return await this.prisma.supplier.create({
        data: {
          ...supplierProfile(dto),
          code,
          name,
          contactName: dto.contactName?.trim() || undefined,
          phone: dto.phone?.trim() || undefined,
          isActive: dto.isActive ?? true,
        },
      });
    } catch (error) {
      if (this.isUniqueConstraintError(error)) {
        throw new ConflictException('Another supplier already uses this code.');
      }
      throw error;
    }
  }

  listSuppliers() {
    return this.prisma.supplier.findMany({
      where: {
        deletedAt: null,
      },
      orderBy: {
        name: 'asc',
      },
    });
  }

  getSupplierCatalog() {
    return Promise.all([
      this.prisma.supplier.findMany({
        where: { deletedAt: null },
        orderBy: [{ isActive: 'desc' }, { name: 'asc' }],
        include: {
          sources: {
            where: { deletedAt: null },
            orderBy: [{ isActive: 'desc' }, { name: 'asc' }],
            include: {
              crawlRuns: {
                take: 1,
                orderBy: { createdAt: 'desc' },
              },
            },
          },
        },
      }),
      this.prisma.product.findMany({
        where: { deletedAt: null },
        orderBy: { name: 'asc' },
        select: {
          id: true,
          name: true,
          slug: true,
          status: true,
          salePriceToman: true,
          suppliers: {
            orderBy: [{ isPreferred: 'desc' }, { updatedAt: 'desc' }],
            include: { supplier: true },
          },
        },
      }),
    ]).then(([suppliers, products]) => ({ suppliers, products }));
  }

  async getPricingCatalog() {
    const [products, platingRates, productHistory, platingHistory] = await Promise.all([
      this.prisma.product.findMany({
        where: { deletedAt: null },
        orderBy: { name: 'asc' },
        select: {
          id: true,
          name: true,
          slug: true,
          status: true,
          salePriceToman: true,
          compareAtPriceToman: true,
          suppliers: {
            where: {
              isActive: true,
              supplier: { isActive: true, deletedAt: null },
            },
            orderBy: [{ isPreferred: 'desc' }, { updatedAt: 'desc' }],
            take: 1,
            select: {
              supplierPriceToman: true,
              priceMode: true,
              isPreferred: true,
              supplier: { select: { id: true, code: true, name: true } },
            },
          },
        },
      }),
      this.prisma.platingRate.findMany({ orderBy: { type: 'asc' } }),
      this.prisma.productPriceHistory.findMany({
        take: 100,
        orderBy: { createdAt: 'desc' },
        include: {
          product: { select: { id: true, name: true, slug: true } },
          changedBy: {
            select: { id: true, phone: true, firstName: true, lastName: true },
          },
        },
      }),
      this.prisma.platingRateHistory.findMany({
        take: 100,
        orderBy: { createdAt: 'desc' },
        include: {
          platingRate: { select: { id: true, type: true } },
          changedBy: {
            select: { id: true, phone: true, firstName: true, lastName: true },
          },
        },
      }),
    ]);

    return { products, platingRates, productHistory, platingHistory };
  }

  async updateSupplier(supplierId: string, dto: UpdateSupplierDto) {
    const code = dto.code?.trim().toUpperCase();
    const name = dto.name?.trim();
    const contactName = dto.contactName === null ? null : dto.contactName?.trim();
    const phone = dto.phone === null ? null : dto.phone?.trim();
    if (code === '' || name === '' || contactName === '' || phone === '') {
      throw new ConflictException('Supplier fields cannot be blank.');
    }

    return this.prisma.$transaction(async (transaction) => {
      const supplier = await transaction.supplier.findFirst({
        where: { id: supplierId, deletedAt: null },
        select: { id: true },
      });
      if (!supplier) throw new NotFoundException('Supplier was not found.');

      try {
        const updated = await transaction.supplier.update({
          where: { id: supplierId },
          data: {
            ...supplierProfile(dto),
            ...(code !== undefined ? { code } : {}),
            ...(name !== undefined ? { name } : {}),
            ...(contactName !== undefined ? { contactName } : {}),
            ...(phone !== undefined ? { phone } : {}),
            ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
          },
        });
        if (dto.isActive === false) {
          await Promise.all([
            transaction.productSupplier.updateMany({
              where: { supplierId, OR: [{ isActive: true }, { isPreferred: true }] },
              data: { isActive: false, isPreferred: false },
            }),
            transaction.supplierSource.updateMany({
              where: { supplierId, isActive: true, deletedAt: null },
              data: { isActive: false },
            }),
          ]);
        }
        return updated;
      } catch (error) {
        if (this.isUniqueConstraintError(error)) {
          throw new ConflictException('Another supplier already uses this code.');
        }
        throw error;
      }
    });
  }

  async listSupplierSources(supplierId: string) {
    const supplier = await this.prisma.supplier.findFirst({
      where: { id: supplierId, deletedAt: null },
      select: { id: true },
    });
    if (!supplier) throw new NotFoundException('Supplier was not found.');

    return this.prisma.supplierSource.findMany({
      where: { supplierId, deletedAt: null },
      orderBy: [{ isActive: 'desc' }, { name: 'asc' }],
      include: {
        crawlRuns: {
          take: 1,
          orderBy: { createdAt: 'desc' },
        },
      },
    });
  }

  async createSupplierSource(supplierId: string, dto: CreateSupplierSourceDto) {
    const supplier = await this.prisma.supplier.findFirst({
      where: { id: supplierId, deletedAt: null },
      select: { id: true, isActive: true },
    });
    if (!supplier) throw new NotFoundException('Supplier was not found.');

    const name = dto.name.trim();
    if (!name) throw new BadRequestException('Supplier source name is required.');
    const location = this.normalizeSupplierSourceUrl(dto.baseUrl);
    const adapterKey = dto.adapterKey?.trim() || null;
    if (isSaatYekSource({ hostname: location.hostname, adapterKey })) {
      throw new BadRequestException('ایجاد منبع ساعت یک مجاز نیست.');
    }
    this.assertCrawlerConfiguration(dto.crawlerType, adapterKey);

    try {
      return await this.prisma.supplierSource.create({
        data: {
          supplierId,
          name,
          baseUrl: location.baseUrl,
          hostname: location.hostname,
          crawlerType: dto.crawlerType,
          adapterKey,
          crawlDelayMs: dto.crawlDelayMs ?? 2000,
          maxConcurrency: dto.maxConcurrency ?? 1,
          isActive: supplier.isActive && (dto.isActive ?? true),
        },
        include: { crawlRuns: true },
      });
    } catch (error) {
      if (this.isUniqueConstraintError(error)) {
        throw new ConflictException('This supplier already has a source for the same hostname.');
      }
      throw error;
    }
  }

  async updateSupplierSource(supplierId: string, sourceId: string, dto: UpdateSupplierSourceDto) {
    const source = await this.prisma.supplierSource.findFirst({
      where: { id: sourceId, supplierId, deletedAt: null },
      select: {
        id: true,
        hostname: true,
        isActive: true,
        crawlerType: true,
        adapterKey: true,
        supplier: { select: { isActive: true, deletedAt: true } },
      },
    });
    if (!source || source.supplier.deletedAt) {
      throw new NotFoundException('Supplier source was not found.');
    }

    const name = dto.name?.trim();
    if (name === '') throw new BadRequestException('Supplier source name is required.');
    const location = dto.baseUrl ? this.normalizeSupplierSourceUrl(dto.baseUrl) : null;
    const adapterKey = dto.adapterKey === null ? null : dto.adapterKey?.trim();
    const effectiveAdapterKey = adapterKey === undefined ? source.adapterKey : adapterKey || null;
    const effectiveCrawlerType = dto.crawlerType ?? source.crawlerType;
    const effectiveHostname = location?.hostname ?? source.hostname;
    const isExistingSaatYek = isSaatYekSource(source);
    if (
      isExistingSaatYek
        ? (dto.isActive === true && !source.isActive) ||
          effectiveHostname !== source.hostname ||
          effectiveAdapterKey !== source.adapterKey
        : isSaatYekSource({ hostname: effectiveHostname, adapterKey: effectiveAdapterKey })
    ) {
      throw new BadRequestException('فعال‌سازی یا تغییر هویت منبع ساعت یک مجاز نیست.');
    }
    this.assertCrawlerConfiguration(effectiveCrawlerType, effectiveAdapterKey);

    try {
      return await this.prisma.supplierSource.update({
        where: { id: source.id },
        data: {
          ...(name !== undefined ? { name } : {}),
          ...(location ? { baseUrl: location.baseUrl, hostname: location.hostname } : {}),
          ...(dto.crawlerType !== undefined ? { crawlerType: dto.crawlerType } : {}),
          ...(adapterKey !== undefined ? { adapterKey: adapterKey || null } : {}),
          ...(dto.crawlDelayMs !== undefined ? { crawlDelayMs: dto.crawlDelayMs } : {}),
          ...(dto.maxConcurrency !== undefined ? { maxConcurrency: dto.maxConcurrency } : {}),
          ...(dto.isActive !== undefined
            ? { isActive: source.supplier.isActive && dto.isActive }
            : {}),
        },
        include: {
          crawlRuns: {
            take: 1,
            orderBy: { createdAt: 'desc' },
          },
        },
      });
    } catch (error) {
      if (this.isUniqueConstraintError(error)) {
        throw new ConflictException('This supplier already has a source for the same hostname.');
      }
      throw error;
    }
  }

  async setProductSupplier(productId: string, supplierId: string, dto: SetProductSupplierDto) {
    return this.prisma.$transaction(async (transaction) => {
      await lockActiveSuppliers(transaction, [supplierId]);
      await lockSourcingProducts(transaction, [productId]);
      return writeProductSupplier(transaction, productId, supplierId, dto);
    });
  }

  async bulkAssignProductSupplier(dto: BulkProductSupplierDto) {
    const productIds = dto.productIds.map((id) => id.toLowerCase()).sort();
    const supplierId = dto.supplierId.toLowerCase();
    return this.prisma.$transaction(async (transaction) => {
      await lockActiveSuppliers(transaction, [supplierId]);
      await lockSourcingProducts(transaction, productIds);
      await transaction.productSupplier.createMany({
        data: productIds.map((productId) => ({ productId, supplierId })),
        skipDuplicates: true,
      });
      if (dto.isPreferred) {
        await transaction.productSupplier.updateMany({
          where: {
            productId: { in: productIds },
            supplierId: { not: supplierId },
            isPreferred: true,
          },
          data: { isPreferred: false },
        });
      }
      await transaction.productSupplier.updateMany({
        where: {
          productId: { in: productIds },
          supplierId,
          ...(dto.isPreferred
            ? { OR: [{ isActive: false }, { isPreferred: false }] }
            : { isActive: false }),
        },
        data: { isActive: true, isPreferred: dto.isPreferred || undefined },
      });
      return { count: productIds.length };
    });
  }

  async getProductPricing(productId: string) {
    const product = await this.prisma.product.findFirst({
      where: {
        id: productId,
        deletedAt: null,
      },
      select: {
        id: true,
        name: true,
        slug: true,
        salePriceToman: true,
        compareAtPriceToman: true,
        supplierPreparationDays: true,
        suppliers: {
          where: {
            isActive: true,
            supplier: {
              isActive: true,
              deletedAt: null,
            },
          },
          orderBy: [{ isPreferred: 'desc' }, { updatedAt: 'desc' }],
          include: {
            supplier: true,
          },
        },
      },
    });

    if (!product) {
      throw new NotFoundException('Product was not found.');
    }

    return product;
  }

  async setSalePrice(productId: string, dto: SetSalePriceDto, actorUserId: string) {
    const change = async (transaction: Prisma.TransactionClient) => {
      const product = await transaction.product.findFirst({
        where: {
          id: productId,
          deletedAt: null,
        },
        select: {
          id: true,
          salePriceToman: true,
          compareAtPriceToman: true,
          status: true,
        },
      });

      if (!product) {
        throw new NotFoundException('Product was not found.');
      }

      const compareAtPriceToman =
        dto.compareAtPriceToman === undefined
          ? product.compareAtPriceToman
          : dto.compareAtPriceToman;

      if (compareAtPriceToman !== null && compareAtPriceToman <= dto.salePriceToman) {
        throw new BadRequestException('Compare-at price must be greater than sale price.');
      }

      if (
        product.salePriceToman === dto.salePriceToman &&
        product.compareAtPriceToman === compareAtPriceToman
      ) {
        const unchanged = await transaction.product.findUniqueOrThrow({
          where: {
            id: productId,
          },
          select: {
            id: true,
            name: true,
            slug: true,
            salePriceToman: true,
            compareAtPriceToman: true,
          },
        });
        return attachHumanAuditEvent(unchanged, {
          title: `قیمت فروش ${unchanged.name} بدون تغییر باقی ماند.`,
          operationType: 'PRICE_CHANGE',
          entityName: unchanged.name,
          changes: [],
        });
      }

      const baseline =
        product.status === ProductStatus.ACTIVE
          ? await activePublicationBaseline(transaction, productId, product.status)
          : null;
      await recordProductPriceHistory(
        transaction,
        productId,
        product,
        { salePriceToman: dto.salePriceToman, compareAtPriceToman },
        actorUserId,
        dto.reason,
      );

      const updated = await transaction.product.update({
        where: {
          id: productId,
        },
        data: {
          salePriceToman: dto.salePriceToman,
          compareAtPriceToman,
        },
        select: {
          id: true,
          name: true,
          slug: true,
          salePriceToman: true,
          compareAtPriceToman: true,
        },
      });
      const previousPriceLabel =
        product.salePriceToman === null ? 'بدون قیمت' : `${product.salePriceToman} تومان`;
      const nextPriceLabel =
        updated.salePriceToman === null ? 'بدون قیمت' : `${updated.salePriceToman} تومان`;
      await preventPublicationRegression(transaction, productId, baseline);
      return attachHumanAuditEvent(updated, {
        title: `قیمت فروش ${updated.name} از ${previousPriceLabel} به ${nextPriceLabel} تغییر کرد.`,
        operationType: 'PRICE_CHANGE',
        entityName: updated.name,
        changes: [
          {
            field: 'salePriceToman',
            label: 'قیمت فروش',
            before: product.salePriceToman,
            after: updated.salePriceToman,
          },
          ...(product.compareAtPriceToman === updated.compareAtPriceToman
            ? []
            : [
                {
                  field: 'compareAtPriceToman',
                  label: 'قیمت قبل از تخفیف',
                  before: product.compareAtPriceToman,
                  after: updated.compareAtPriceToman,
                },
              ]),
        ],
      });
    };
    try {
      return await this.prisma.$transaction(change, { isolationLevel: 'Serializable' });
    } catch (error) {
      if (typeof error === 'object' && error && 'code' in error && error.code === 'P2034') {
        throw new ConflictException('قیمت هم‌زمان تغییر کرد. صفحه را تازه کنید.');
      }
      throw error;
    }
  }

  async getCampaignBasePrices(productId: string): Promise<ProductCampaignBasePricesDto> {
    const product = await this.prisma.product.findFirst({
      where: { id: productId, deletedAt: null },
      select: campaignBasePriceSelect,
    });
    if (!product) throw new NotFoundException('Product was not found.');
    const row = (variant?: (typeof product.variants)[number]) => {
      const { ordinaryToman, baseToman } = effectiveCampaignPrice(
        product,
        variant,
        product.variants.length,
      );
      return {
        variantId: variant?.id ?? null,
        ordinaryToman,
        baseToman,
        valid: hasValidCampaignBase(ordinaryToman, baseToman),
      };
    };
    return { product: row(), variants: product.variants.map(row) };
  }

  async setCampaignBasePrice(
    productId: string,
    dto: SetCampaignBasePriceDto,
    actorUserId: string,
  ): Promise<CampaignBasePriceRowDto> {
    return this.prisma.$transaction(async (tx) => {
      const products = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM "products" WHERE id = ${productId}::uuid AND "deletedAt" IS NULL FOR UPDATE
      `;
      if (!products.length) throw new NotFoundException('Product was not found.');
      await tx.$queryRaw`
        SELECT id FROM "product_variants"
        WHERE "productId" = ${productId}::uuid AND "deletedAt" IS NULL AND "isActive"
        ORDER BY id FOR UPDATE
      `;
      const product = await tx.product.findUniqueOrThrow({
        where: { id: productId },
        select: campaignBasePriceSelect,
      });
      const requestedVariantId = dto.variantId?.toLowerCase();
      const variant = product.variants.find(({ id }) => id === requestedVariantId);
      if (requestedVariantId && !variant)
        throw new NotFoundException('Active variant was not found.');
      if (variant && product.variants.length === 1)
        throw new BadRequestException('Set the campaign base price on the single-variant product.');
      const { ordinaryToman, baseToman } = effectiveCampaignPrice(
        product,
        variant,
        product.variants.length,
      );
      if (baseToman !== dto.expectedBaseToman)
        throw new ConflictException('The campaign base price changed. Reload the product.');
      const soleOrdinary =
        product.variants.length === 1
          ? effectiveCampaignPrice(product, product.variants[0], 1).ordinaryToman
          : ordinaryToman;
      const minimumBaseToman = Math.max(ordinaryToman ?? 0, soleOrdinary ?? 0);
      if (dto.baseToman !== null && !hasValidCampaignBase(minimumBaseToman, dto.baseToman))
        throw new BadRequestException(
          'The campaign base price must be at least the ordinary sale price.',
        );
      const result = {
        variantId: variant?.id ?? null,
        ordinaryToman,
        baseToman: dto.baseToman,
        valid: hasValidCampaignBase(ordinaryToman, dto.baseToman),
      };
      if (baseToman === dto.baseToman) return result;

      const data = { campaignBasePriceToman: dto.baseToman };
      if (variant) await tx.productVariant.update({ where: { id: variant.id }, data });
      else await tx.product.update({ where: { id: productId }, data });
      await tx.campaignBasePriceHistory.create({
        data: {
          productId,
          variantId: result.variantId,
          actorUserId,
          previousToman: baseToman,
          newToman: dto.baseToman,
          ordinaryToman: minimumBaseToman || null,
          reason: sanitizeAuditText(dto.reason, 500),
        },
      });
      return attachHumanAuditEvent(result, {
        title: `مبنای قیمت کمپین برای «${product.name}» تغییر کرد.`,
        entityName: product.name,
        operationType: 'PRICE_CHANGE',
        changes: [
          {
            field: 'campaignBasePriceToman',
            label: 'قیمت پایهٔ کمپین',
            before: baseToman,
            after: dto.baseToman,
          },
        ],
      });
    });
  }

  async listPriceHistory(productId: string) {
    const product = await this.prisma.product.findFirst({
      where: {
        id: productId,
        deletedAt: null,
      },
      select: {
        id: true,
      },
    });

    if (!product) {
      throw new NotFoundException('Product was not found.');
    }

    return this.prisma.productPriceHistory.findMany({
      where: {
        productId,
      },
      orderBy: {
        createdAt: 'desc',
      },
      include: {
        changedBy: {
          select: {
            id: true,
            phone: true,
            firstName: true,
            lastName: true,
          },
        },
      },
    });
  }

  private isUniqueConstraintError(error: unknown): boolean {
    return typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002';
  }

  private normalizeSupplierSourceUrl(value: string): Readonly<{
    baseUrl: string;
    hostname: string;
  }> {
    let url: URL;
    try {
      url = new URL(value.trim());
    } catch {
      throw new BadRequestException('Supplier source URL is invalid.');
    }
    if (
      !['http:', 'https:'].includes(url.protocol) ||
      url.username ||
      url.password ||
      !url.hostname.includes('.') ||
      url.hostname === 'localhost' ||
      /^\d{1,3}(?:\.\d{1,3}){3}$/.test(url.hostname) ||
      url.hostname.includes(':') ||
      url.hostname.endsWith('.local')
    ) {
      throw new BadRequestException('Supplier source must use a public HTTP or HTTPS hostname.');
    }

    url.search = '';
    url.hash = '';
    url.pathname = url.pathname === '/' ? '/' : url.pathname.replace(/\/+$/, '');
    return {
      baseUrl: url.toString(),
      hostname: url.hostname.toLowerCase(),
    };
  }

  private assertCrawlerConfiguration(crawlerType: string, adapterKey: string | null): void {
    if (crawlerType === 'CUSTOM_ADAPTER' && !adapterKey) {
      throw new BadRequestException('Custom crawler sources require an adapter key.');
    }
  }
}
