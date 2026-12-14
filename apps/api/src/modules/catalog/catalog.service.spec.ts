import { BadRequestException, NotFoundException } from '@nestjs/common';
import { ProductStatus, SeoRedirectEntityType, SizeMode } from '../../generated/prisma/enums';
import type { PrismaService } from '../../infrastructure/database/prisma.service';
import { CatalogService } from './catalog.service';
import type { PublicMediaUrlService } from './public-media-url.service';
import type { CreateProductDto } from './dto/create-product.dto';
import { PublicCatalogSort } from './dto/public-catalog-query.dto';

describe('CatalogService', () => {
  const prisma = {
    media: {
      create: jest.fn(),
      findFirst: jest.fn(),
    },
    category: {
      create: jest.fn(),
      findFirst: jest.fn(),
      findMany: jest.fn(),
    },
    brand: {
      create: jest.fn(),
      findMany: jest.fn(),
    },
    country: {
      create: jest.fn(),
      findMany: jest.fn(),
    },
    size: {
      create: jest.fn(),
      findMany: jest.fn(),
    },
    product: {
      findMany: jest.fn(),
      findFirst: jest.fn(),
      count: jest.fn(),
      update: jest.fn(),
    },
    $queryRaw: jest.fn(),
    $executeRaw: jest.fn(),
    $transaction: jest.fn(),
  };

  const publicMediaUrl = {
    resolve: jest.fn((storageKey: string) => `https://media.hamidian.shop/${storageKey}`),
  };

  let service: CatalogService;

  beforeEach(() => {
    jest.clearAllMocks();
    prisma.$transaction.mockReset();
    service = new CatalogService(
      prisma as unknown as PrismaService,
      publicMediaUrl as unknown as PublicMediaUrlService,
    );
  });

  it.each([
    ['a watch', { kind: 'WATCH' }, 'ساعت'],
    ['an unclassified item', {}, 'نوع کالا'],
  ])('refuses to create %s in the catalog', async (_label, classification, message) => {
    const dto = {
      name: 'Sample product',
      slug: 'sample-product',
      sizeMode: SizeMode.NONE,
      variants: [{ sku: 'SAMPLE-1' }],
      ...classification,
    };
    prisma.$transaction.mockRejectedValueOnce(new Error('Unexpected catalog write'));

    await expect(service.createProduct(dto as CreateProductDto)).rejects.toThrow(message);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it.each([
    [null, null, 'نوع کالا'],
    ['JEWELRY', { hostname: 'saatyek.com', adapterKey: null }, 'ساعت یک'],
  ])(
    'blocks publication of a retired or unclassified product',
    async (kind, supplierSource, message) => {
      const transaction = {
        product: {
          findFirst: jest.fn().mockResolvedValue({
            id: 'archived-product',
            kind,
            categories: [],
            supplierImportDraft: supplierSource && { supplierSource },
          }),
          update: jest.fn().mockResolvedValue({ status: 'ACTIVE' }),
        },
      };
      prisma.product.findFirst.mockResolvedValue({ id: 'archived-product' });
      prisma.product.update.mockResolvedValue({ status: 'ACTIVE' });
      prisma.$transaction.mockImplementationOnce((callback) => callback(transaction));

      await expect(
        service.updateProductStatus('archived-product', ProductStatus.ACTIVE),
      ).rejects.toThrow(message);
      expect(prisma.product.update).not.toHaveBeenCalled();
      expect(transaction.product.update).not.toHaveBeenCalled();
    },
  );

  it('normalizes country ISO codes to uppercase', async () => {
    prisma.country.create.mockResolvedValue({
      id: '10000000-0000-4000-8000-000000000001',
    });

    await service.createCountry({
      name: 'Iran',
      slug: 'iran',
      isoCode: 'ir',
    });

    expect(prisma.country.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          isoCode: 'IR',
        }),
      }),
    );
  });

  it('keeps variant-priced products priced when refreshing a wishlist snapshot', async () => {
    prisma.product.findMany.mockResolvedValueOnce([
      {
        id: 'silver-id',
        slug: 'silver-pendant',
        name: 'آویز نقره',
        salePriceToman: null,
        compareAtPriceToman: null,
        variants: [
          { salePriceToman: 120_000, compareAtPriceToman: null },
          { salePriceToman: 90_000, compareAtPriceToman: 100_000 },
        ],
      },
    ]);

    await expect(service.reviewWishlist(['silver-id'])).resolves.toEqual({
      items: [
        {
          id: 'silver-id',
          slug: 'silver-pendant',
          name: 'آویز نقره',
          salePriceToman: 90_000,
          compareAtPriceToman: 100_000,
        },
      ],
    });
  });

  it('rejects a product without variants', async () => {
    await expect(
      service.createProduct({
        kind: 'JEWELRY',
        name: 'Silver Ring',
        slug: 'silver-ring',
        sizeMode: SizeMode.NONE,
        variants: [],
      }),
    ).rejects.toBeInstanceOf(BadRequestException);

    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('rejects a size on a non-sized product', async () => {
    await expect(
      service.createProduct({
        kind: 'JEWELRY',
        name: 'Silver Pendant',
        slug: 'silver-pendant',
        sizeMode: SizeMode.FREE_SIZE,
        variants: [
          {
            sku: 'PENDANT-1',
            sizeId: '10000000-0000-4000-8000-000000000001',
          },
        ],
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('requires every sized variant to have a unique size', async () => {
    const sizeId = '10000000-0000-4000-8000-000000000001';

    await expect(
      service.createProduct({
        kind: 'JEWELRY',
        name: 'Silver Ring',
        slug: 'silver-ring',
        sizeMode: SizeMode.SIZED,
        variants: [
          {
            sku: 'RING-1',
            sizeId,
          },
          {
            sku: 'RING-2',
            sizeId,
          },
        ],
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('creates a product and all catalog relations in one transaction', async () => {
    const brandId = '10000000-0000-4000-8000-000000000001';
    const countryId = '10000000-0000-4000-8000-000000000002';
    const categoryId = '10000000-0000-4000-8000-000000000003';
    const sizeId = '10000000-0000-4000-8000-000000000004';
    const mediaId = '10000000-0000-4000-8000-000000000005';
    const productId = '10000000-0000-4000-8000-000000000006';

    const transaction = {
      brand: {
        findFirst: jest.fn().mockResolvedValue({ id: brandId }),
      },
      country: {
        findFirst: jest.fn().mockResolvedValue({ id: countryId }),
      },
      category: {
        findMany: jest.fn().mockResolvedValue([{ id: categoryId }]),
      },
      size: {
        findMany: jest
          .fn()
          .mockResolvedValue([
            { id: sizeId, groupId: 'group-ring', group: { isActive: true, deletedAt: null } },
          ]),
      },
      media: {
        findMany: jest.fn().mockResolvedValue([{ id: mediaId }]),
      },
      product: {
        create: jest.fn().mockResolvedValue({ id: productId }),
        findUnique: jest.fn().mockResolvedValue(null),
        findUniqueOrThrow: jest.fn().mockResolvedValue({
          id: productId,
          name: 'Silver Ring',
        }),
      },
      seoRedirect: { findUnique: jest.fn().mockResolvedValue(null) },
      productCategory: {
        createMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      productVariant: {
        createMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      productMedia: {
        createMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      productAttribute: {
        createMany: jest.fn().mockResolvedValue({ count: 2 }),
      },
    };

    prisma.$transaction.mockImplementation(
      async (callback: (client: typeof transaction) => Promise<unknown>) => callback(transaction),
    );

    const dto: CreateProductDto = {
      kind: 'JEWELRY',
      name: 'Silver Ring',
      slug: 'silver-ring',
      status: ProductStatus.DRAFT,
      sizeMode: SizeMode.SIZED,
      salePriceToman: 850_000,
      brandId,
      countryId,
      categoryIds: [categoryId],
      variants: [
        {
          sku: 'RING-52',
          sizeId,
          weightGrams: 4.25,
        },
      ],
      media: [
        {
          mediaId,
          isPrimary: true,
        },
      ],
      attributes: [
        { key: ' نوع   آبکاری ', value: ' رودیوم ', sortOrder: 2 },
        { key: 'جنس نگین', value: 'زیرکونیا', sortOrder: 1 },
      ],
    };

    await expect(service.createProduct(dto)).resolves.toEqual({
      id: productId,
      name: 'Silver Ring',
    });

    expect(transaction.product.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        kind: 'JEWELRY',
        name: 'Silver Ring',
        slug: 'silver-ring',
        status: ProductStatus.DRAFT,
        sizeMode: SizeMode.SIZED,
        brandId,
        countryId,
      }),
      select: {
        id: true,
      },
    });

    expect(transaction.productVariant.createMany).toHaveBeenCalledWith({
      data: [
        expect.objectContaining({
          productId,
          sku: 'RING-52',
          sizeId,
          weightGrams: 4.25,
        }),
      ],
    });

    expect(transaction.productMedia.createMany).toHaveBeenCalledWith({
      data: [
        expect.objectContaining({
          productId,
          mediaId,
          isPrimary: true,
        }),
      ],
    });
    expect(transaction.productAttribute.createMany).toHaveBeenCalledWith({
      data: [
        { productId, key: 'جنس نگین', value: 'زیرکونیا', sortOrder: 1 },
        { productId, key: 'نوع آبکاری', value: 'رودیوم', sortOrder: 2 },
      ],
    });
  });

  it('atomically links an imported supplier draft to the created product', async () => {
    const draftId = '10000000-0000-4000-8000-000000000020';
    const productId = '10000000-0000-4000-8000-000000000021';
    const actorUserId = '10000000-0000-4000-8000-000000000022';
    const transaction = {
      supplierProductImportDraft: {
        findUnique: jest.fn().mockResolvedValue({
          id: draftId,
          status: 'PENDING_REVIEW',
          productId: null,
          supplierSource: {
            hostname: 'bsjsilver.com',
            adapterKey: 'bsj-silver',
            isActive: true,
            deletedAt: null,
            supplier: { isActive: true, deletedAt: null },
          },
        }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      product: {
        create: jest.fn().mockResolvedValue({ id: productId }),
        findUnique: jest.fn().mockResolvedValue(null),
        findUniqueOrThrow: jest.fn().mockResolvedValue({ id: productId, name: 'Silver Bracelet' }),
      },
      seoRedirect: { findUnique: jest.fn().mockResolvedValue(null) },
      productVariant: { createMany: jest.fn().mockResolvedValue({ count: 1 }) },
      productCategory: { createMany: jest.fn() },
      productMedia: { createMany: jest.fn() },
      productAttribute: { createMany: jest.fn() },
      brand: { findFirst: jest.fn() },
      country: { findFirst: jest.fn() },
      category: { findMany: jest.fn() },
      size: { findMany: jest.fn() },
      media: { findMany: jest.fn() },
    };
    prisma.$transaction.mockImplementation(
      async (callback: (client: typeof transaction) => Promise<unknown>) => callback(transaction),
    );

    await expect(
      service.createProduct(
        {
          supplierImportDraftId: draftId,
          kind: 'JEWELRY',
          name: 'Silver Bracelet',
          slug: 'silver-bracelet',
          sizeMode: SizeMode.NONE,
          salePriceToman: 30_000_000,
          variants: [{ sku: 'BRACELET-1' }],
        },
        actorUserId,
      ),
    ).resolves.toEqual({ id: productId, name: 'Silver Bracelet' });

    expect(transaction.supplierProductImportDraft.updateMany).toHaveBeenCalledWith({
      where: expect.objectContaining({
        id: draftId,
        productId: null,
        supplierSource: expect.objectContaining({ isActive: true, deletedAt: null }),
      }),
      data: expect.objectContaining({
        productId,
        status: 'IMPORTED',
        reviewedByUserId: actorUserId,
        importedByUserId: actorUserId,
      }),
    });
  });

  it('rejects more than one primary product media item', async () => {
    const dto: CreateProductDto = {
      kind: 'JEWELRY',
      name: 'Silver Necklace',
      slug: 'silver-necklace',
      sizeMode: SizeMode.NONE,
      variants: [{ sku: 'NECKLACE-1' }],
      media: [
        {
          mediaId: '10000000-0000-4000-8000-000000000001',
          isPrimary: true,
        },
        {
          mediaId: '10000000-0000-4000-8000-000000000002',
          isPrimary: true,
        },
      ],
    };

    await expect(service.createProduct(dto)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('filters and paginates the administrative product list', async () => {
    const products = [{ id: '10000000-0000-4000-8000-000000000001', media: [] }];
    prisma.$transaction.mockResolvedValue([products, 21]);

    await expect(
      service.listProducts({ q: 'ring', status: ProductStatus.ACTIVE, page: 2, limit: 10 }),
    ).resolves.toEqual({ items: products, total: 21, page: 2, limit: 10 });

    expect(prisma.product.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        skip: 10,
        take: 10,
        where: expect.objectContaining({ status: ProductStatus.ACTIVE }),
      }),
    );
  });

  it('updates the preferred category and preserves existing membership rows atomically', async () => {
    const productId = '10000000-0000-4000-8000-000000000001';
    const categoryId = '10000000-0000-4000-8000-000000000002';
    const transaction = {
      product: {
        findFirst: jest.fn().mockResolvedValue({
          id: productId,
          categories: [],
          salePriceToman: 4_000_000,
          compareAtPriceToman: 5_000_000,
        }),
        update: jest.fn(),
        findUniqueOrThrow: jest
          .fn()
          .mockResolvedValue({ id: productId, name: 'Updated ring', media: [] }),
      },
      brand: { findFirst: jest.fn() },
      country: { findFirst: jest.fn() },
      category: { findMany: jest.fn().mockResolvedValue([{ id: categoryId }]) },
      productCategory: {
        deleteMany: jest.fn(),
        createMany: jest.fn(),
      },
      productAttribute: {
        deleteMany: jest.fn(),
        createMany: jest.fn(),
      },
    };
    prisma.$transaction.mockImplementation(
      async (callback: (client: typeof transaction) => Promise<unknown>) => callback(transaction),
    );

    await expect(
      service.updateProduct(productId, {
        name: 'Updated ring',
        salePriceToman: 4_200_000,
        categoryIds: [categoryId],
        primaryCategoryId: categoryId,
        attributes: [{ key: 'جنس نگین', value: 'زیرکونیا', sortOrder: 1 }],
      }),
    ).resolves.toEqual({ id: productId, name: 'Updated ring', media: [] });

    expect(transaction.product.update).toHaveBeenCalledWith({
      where: { id: productId },
      data: expect.objectContaining({
        name: 'Updated ring',
        salePriceToman: 4_200_000,
        primaryCategoryId: categoryId,
      }),
    });
    expect(transaction.productCategory.deleteMany).toHaveBeenCalledWith({
      where: { productId, categoryId: { notIn: [categoryId] } },
    });
    expect(transaction.productCategory.createMany).toHaveBeenCalledWith({
      data: [{ productId, categoryId }],
      skipDuplicates: true,
    });
    expect(transaction.productAttribute.deleteMany).toHaveBeenCalledWith({ where: { productId } });
    expect(transaction.productAttribute.createMany).toHaveBeenCalledWith({
      data: [{ productId, key: 'جنس نگین', value: 'زیرکونیا', sortOrder: 1 }],
    });
  });

  it('rejects an unassigned preferred category and clears the preference when its membership is removed', async () => {
    const productId = '10000000-0000-4000-8000-000000000001';
    const oldCategoryId = '10000000-0000-4000-8000-000000000002';
    const newCategoryId = '10000000-0000-4000-8000-000000000003';
    const transaction = {
      product: {
        findFirst: jest.fn().mockResolvedValue({
          id: productId,
          categories: [],
          primaryCategoryId: oldCategoryId,
          salePriceToman: null,
          compareAtPriceToman: null,
        }),
        update: jest.fn(),
        findUniqueOrThrow: jest.fn().mockResolvedValue({ id: productId, media: [] }),
      },
      category: { findMany: jest.fn().mockResolvedValue([{ id: newCategoryId }]) },
      productCategory: { deleteMany: jest.fn(), createMany: jest.fn() },
    };
    prisma.$transaction.mockImplementation(
      async (callback: (client: typeof transaction) => Promise<unknown>) => callback(transaction),
    );

    await expect(
      service.updateProduct(productId, {
        primaryCategoryId: oldCategoryId,
        categoryIds: [newCategoryId],
      }),
    ).rejects.toThrow('Primary category must be an active assigned category.');
    expect(transaction.product.update).not.toHaveBeenCalled();
    await service.updateProduct(productId, { categoryIds: [newCategoryId] });
    expect(transaction.product.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ primaryCategoryId: null }),
      }),
    );
  });

  it('rejects blank or duplicate product attribute keys before opening a transaction', async () => {
    await expect(
      service.createProduct({
        kind: 'JEWELRY',
        name: 'Silver Ring',
        slug: 'silver-ring',
        sizeMode: SizeMode.NONE,
        variants: [{ sku: 'RING-1' }],
        attributes: [
          { key: 'جنس نگین', value: 'زیرکونیا', sortOrder: 1 },
          { key: ' جنس   نگین ', value: 'کریستال', sortOrder: 2 },
        ],
      }),
    ).rejects.toBeInstanceOf(BadRequestException);

    await expect(
      service.createProduct({
        kind: 'JEWELRY',
        name: 'Silver Ring',
        slug: 'silver-ring',
        sizeMode: SizeMode.NONE,
        variants: [{ sku: 'RING-2' }],
        attributes: [{ key: '   ', value: 'زیرکونیا', sortOrder: 1 }],
      }),
    ).rejects.toBeInstanceOf(BadRequestException);

    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('records a permanent redirect when the product slug changes', async () => {
    const productId = '10000000-0000-4000-8000-000000000001';
    const transaction = {
      product: {
        findFirst: jest.fn().mockResolvedValue({
          id: productId,
          categories: [],
          slug: 'old-ring',
          seoCanonicalPath: '/products/old-ring',
          salePriceToman: 4_000_000,
          compareAtPriceToman: null,
        }),
        update: jest.fn(),
        updateMany: jest.fn(),
        findUnique: jest.fn().mockResolvedValue(null),
        findUniqueOrThrow: jest.fn().mockResolvedValue({ id: productId, media: [] }),
      },
      seoRedirect: {
        findUnique: jest.fn().mockResolvedValue(null),
        findMany: jest.fn().mockResolvedValue([{ sourcePath: '/products/old-ring' }]),
        deleteMany: jest.fn(),
        updateMany: jest.fn(),
        upsert: jest.fn(),
      },
    };
    prisma.$transaction.mockImplementation(
      async (callback: (client: typeof transaction) => Promise<unknown>) => callback(transaction),
    );

    await service.updateProduct(productId, { slug: 'new-ring' });

    expect(transaction.product.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ seoCanonicalPath: null }) }),
    );
    expect(transaction.product.updateMany).toHaveBeenCalledWith({
      where: {
        id: { not: productId },
        deletedAt: null,
        seoCanonicalPath: { in: ['/products/old-ring', '/products/old-ring/'] },
      },
      data: { seoCanonicalPath: '/products/new-ring' },
    });
    expect(transaction.seoRedirect.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { sourcePath: '/products/old-ring' },
        create: expect.objectContaining({
          destinationPath: '/products/new-ring',
          entityType: SeoRedirectEntityType.PRODUCT,
          entityId: productId,
        }),
      }),
    );
  });

  it('archives a product through the shared status transition', async () => {
    const productId = '10000000-0000-4000-8000-000000000001';
    prisma.product.findFirst.mockResolvedValue({ id: productId });
    prisma.product.update.mockResolvedValue({ id: productId, status: ProductStatus.ARCHIVED });

    await expect(service.updateProductStatus(productId, ProductStatus.ARCHIVED)).resolves.toEqual({
      id: productId,
      status: ProductStatus.ARCHIVED,
    });
    expect(prisma.product.update).toHaveBeenCalledWith({
      where: { id: productId },
      data: { status: ProductStatus.ARCHIVED },
    });
  });

  it('returns only active categories through the public catalog projection', async () => {
    prisma.$queryRaw.mockResolvedValueOnce([
      {
        id: '10000000-0000-4000-8000-000000000001',
        activeProductCount: 1n,
        activeSubtreeProductCount: 1n,
      },
    ]);
    prisma.category.findMany.mockResolvedValue([
      {
        id: '10000000-0000-4000-8000-000000000001',
        name: 'Rings',
        slug: 'rings',
        description: null,
        seoTitle: null,
        seoDescription: null,
        seoCanonicalPath: null,
        seoNoIndex: false,
        seoOgMedia: null,
        parentId: null,
        sortOrder: 0,
        _count: { products: 1 },
        image: {
          storageKey: 'categories/rings.jpg',
          mimeType: 'image/jpeg',
          altText: 'Silver rings',
          width: 1200,
          height: 1200,
          deletedAt: null,
        },
        featuredImage: {
          storageKey: 'categories/rings-featured.jpg',
          mimeType: 'image/jpeg',
          altText: 'Rings collection',
          width: 1200,
          height: 900,
          deletedAt: null,
        },
        heroMobileImage: {
          storageKey: 'categories/rings-mobile.jpg',
          mimeType: 'image/jpeg',
          altText: 'Silver rings',
          width: 1086,
          height: 1448,
          deletedAt: null,
        },
      },
    ]);

    await expect(service.listPublicCategories()).resolves.toEqual([
      {
        id: '10000000-0000-4000-8000-000000000001',
        name: 'Rings',
        slug: 'rings',
        description: null,
        seoTitle: null,
        seoDescription: null,
        seoCanonicalPath: null,
        seoNoIndex: false,
        seoOgMedia: null,
        parentId: null,
        sortOrder: 0,
        hasProducts: true,
        activeProductCount: 1,
        activeSubtreeProductCount: 1,
        image: {
          url: 'https://media.hamidian.shop/categories/rings.jpg',
          mimeType: 'image/jpeg',
          altText: 'Silver rings',
          width: 1200,
          height: 1200,
        },
        featuredImage: {
          url: 'https://media.hamidian.shop/categories/rings-featured.jpg',
          mimeType: 'image/jpeg',
          altText: 'Rings collection',
          width: 1200,
          height: 900,
        },
        heroMobileImage: {
          url: 'https://media.hamidian.shop/categories/rings-mobile.jpg',
          mimeType: 'image/jpeg',
          altText: 'Silver rings',
          width: 1086,
          height: 1448,
        },
      },
    ]);

    expect(prisma.category.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          isActive: true,
          deletedAt: null,
        },
      }),
    );
  });

  it('projects the active origin country for public brands', async () => {
    prisma.brand.findMany.mockResolvedValue([
      {
        id: '10000000-0000-4000-8000-000000000001',
        name: 'Hamidian',
        slug: 'hamidian',
        description: null,
        _count: { products: 1 },
        originCountry: {
          id: '20000000-0000-4000-8000-000000000001',
          name: 'ایران',
          slug: 'iran',
          isoCode: 'IR',
          isActive: true,
          deletedAt: null,
        },
        image: null,
        heroImage: {
          storageKey: 'brands/hamidian-hero.webp',
          mimeType: 'image/webp',
          altText: 'کالکشن حمیدیان',
          width: 1920,
          height: 900,
          deletedAt: null,
        },
        heroMobileImage: {
          storageKey: 'brands/hamidian-hero-mobile.webp',
          mimeType: 'image/webp',
          altText: 'کالکشن حمیدیان',
          width: 1086,
          height: 1448,
          deletedAt: null,
        },
      },
    ]);

    await expect(service.listPublicBrands()).resolves.toEqual([
      expect.objectContaining({
        id: '10000000-0000-4000-8000-000000000001',
        hasProducts: true,
        originCountry: {
          id: '20000000-0000-4000-8000-000000000001',
          name: 'ایران',
          slug: 'iran',
          isoCode: 'IR',
        },
        heroImage: {
          url: 'https://media.hamidian.shop/brands/hamidian-hero.webp',
          mimeType: 'image/webp',
          altText: 'کالکشن حمیدیان',
          width: 1920,
          height: 900,
        },
        heroMobileImage: {
          url: 'https://media.hamidian.shop/brands/hamidian-hero-mobile.webp',
          mimeType: 'image/webp',
          altText: 'کالکشن حمیدیان',
          width: 1086,
          height: 1448,
        },
      }),
    ]);
  });

  it('marks empty public brands and keeps category ancestors available to storefront filters', async () => {
    prisma.$queryRaw.mockResolvedValueOnce([
      { id: 'parent', activeProductCount: 0n, activeSubtreeProductCount: 1n },
      { id: 'child', activeProductCount: 1n, activeSubtreeProductCount: 1n },
      { id: 'empty', activeProductCount: 0n, activeSubtreeProductCount: 0n },
    ]);
    prisma.category.findMany.mockResolvedValue([
      {
        id: 'parent',
        name: 'Jewelry',
        slug: 'jewelry',
        description: null,
        seoTitle: null,
        seoDescription: null,
        seoCanonicalPath: null,
        seoNoIndex: false,
        seoOgMedia: null,
        parentId: null,
        sortOrder: 0,
        updatedAt: new Date('2026-09-28T00:00:00.000Z'),
        _count: { products: 0 },
        image: null,
        heroMobileImage: null,
      },
      {
        id: 'child',
        name: 'Rings',
        slug: 'rings',
        description: null,
        seoTitle: null,
        seoDescription: null,
        seoCanonicalPath: null,
        seoNoIndex: false,
        seoOgMedia: null,
        parentId: 'parent',
        sortOrder: 0,
        updatedAt: new Date('2026-09-28T00:00:00.000Z'),
        _count: { products: 1 },
        image: null,
        heroMobileImage: null,
      },
      {
        id: 'empty',
        name: 'Empty',
        slug: 'empty',
        description: null,
        seoTitle: null,
        seoDescription: null,
        seoCanonicalPath: null,
        seoNoIndex: false,
        seoOgMedia: null,
        parentId: null,
        sortOrder: 0,
        updatedAt: new Date('2026-09-28T00:00:00.000Z'),
        _count: { products: 0 },
        image: null,
        heroMobileImage: null,
      },
    ]);
    prisma.brand.findMany.mockResolvedValue([
      {
        id: 'active-brand',
        name: 'Active',
        slug: 'active',
        description: null,
        seoTitle: null,
        seoDescription: null,
        seoCanonicalPath: null,
        seoNoIndex: false,
        seoOgMedia: null,
        updatedAt: new Date('2026-09-28T00:00:00.000Z'),
        originCountry: null,
        _count: { products: 1 },
        image: null,
        heroImage: null,
        heroMobileImage: null,
      },
      {
        id: 'empty-brand',
        name: 'Empty',
        slug: 'empty',
        description: null,
        seoTitle: null,
        seoDescription: null,
        seoCanonicalPath: null,
        seoNoIndex: false,
        seoOgMedia: null,
        updatedAt: new Date('2026-09-28T00:00:00.000Z'),
        originCountry: null,
        _count: { products: 0 },
        image: null,
        heroImage: null,
        heroMobileImage: null,
      },
    ]);

    const [categories, brands] = await Promise.all([
      service.listPublicCategories(),
      service.listPublicBrands(),
    ]);

    expect(categories.map(({ slug, hasProducts }) => ({ slug, hasProducts }))).toEqual([
      { slug: 'jewelry', hasProducts: true },
      { slug: 'rings', hasProducts: true },
      { slug: 'empty', hasProducts: false },
    ]);
    expect(brands.map(({ slug, hasProducts }) => ({ slug, hasProducts }))).toEqual([
      { slug: 'active', hasProducts: true },
      { slug: 'empty', hasProducts: false },
    ]);
  });

  it('paginates public products and excludes internal supplier data from the query', async () => {
    prisma.category.findMany.mockResolvedValue([
      {
        id: '10000000-0000-4000-8000-000000000001',
        slug: 'rings',
        parentId: null,
      },
    ]);
    prisma.product.findMany.mockResolvedValue([]);

    await expect(
      service.listPublicProducts({
        page: 2,
        pageSize: 12,
        category: 'rings',
      }),
    ).resolves.toEqual({
      items: [],
      page: 2,
      pageSize: 12,
      total: 0,
      totalPages: 0,
    });

    const query = prisma.product.findMany.mock.calls[0]?.[0];

    expect(query).toEqual(
      expect.objectContaining({
        where: expect.objectContaining({
          status: ProductStatus.ACTIVE,
          deletedAt: null,
        }),
      }),
    );
    expect(query.select).not.toHaveProperty('suppliers');
    expect(query.select).not.toHaveProperty('priceHistory');
    expect(query).not.toHaveProperty('skip');
    expect(query).not.toHaveProperty('take');
    expect(prisma.product.count).not.toHaveBeenCalled();
  });

  it('includes active descendant categories when filtering a parent collection', async () => {
    const parentId = '10000000-0000-4000-8000-000000000001';
    const childId = '10000000-0000-4000-8000-000000000002';
    const grandchildId = '10000000-0000-4000-8000-000000000003';

    prisma.category.findMany.mockResolvedValue([
      { id: parentId, slug: 'jewelry', parentId: null },
      { id: childId, slug: 'rings', parentId },
      { id: grandchildId, slug: 'silver-rings', parentId: childId },
    ]);
    prisma.product.findMany.mockResolvedValue([]);

    await service.listPublicProducts({
      category: 'jewelry',
    });

    expect(prisma.category.findMany).toHaveBeenCalledWith({
      where: {
        isActive: true,
        deletedAt: null,
      },
      select: {
        id: true,
        slug: true,
        parentId: true,
      },
    });

    const query = prisma.product.findMany.mock.calls[0]?.[0];
    const categoryIds = query?.where?.categories?.some?.categoryId?.in;

    expect(categoryIds).toEqual(expect.arrayContaining([parentId, childId, grandchildId]));
    expect(categoryIds).toHaveLength(3);
  });

  it('filters public products by an active manufacturer country slug', async () => {
    prisma.product.findMany.mockResolvedValue([]);

    await service.listPublicProducts({ country: 'italy' });

    expect(prisma.product.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          country: {
            is: { slug: 'italy', isActive: true, deletedAt: null },
          },
        }),
      }),
    );
  });

  it('uses deterministic price ordering and keeps null prices last', async () => {
    prisma.product.findMany.mockResolvedValue([]);

    await service.listPublicProducts({
      sort: PublicCatalogSort.PRICE_ASC,
    });

    expect(prisma.product.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        orderBy: [
          {
            salePriceToman: {
              sort: 'asc',
              nulls: 'last',
            },
          },
          { createdAt: 'desc' },
          { id: 'asc' },
        ],
      }),
    );
  });

  it('prioritizes available products before paginating while preserving catalog order', async () => {
    const availableFirstId = '10000000-0000-4000-8000-000000000011';
    const unavailableId = '10000000-0000-4000-8000-000000000012';
    const availableSecondId = '10000000-0000-4000-8000-000000000013';
    const activeWarehouse = {
      isActive: true,
      deletedAt: null,
    };

    prisma.product.findMany
      .mockResolvedValueOnce([
        {
          id: availableFirstId,
          variants: [
            {
              inventories: [{ onHand: 2, reserved: 1, warehouse: activeWarehouse }],
            },
          ],
        },
        {
          id: unavailableId,
          variants: [
            {
              inventories: [{ onHand: 1, reserved: 1, warehouse: activeWarehouse }],
            },
          ],
        },
        {
          id: availableSecondId,
          variants: [
            {
              inventories: [{ onHand: 3, reserved: 0, warehouse: activeWarehouse }],
            },
          ],
        },
      ])
      .mockResolvedValueOnce([
        {
          id: availableSecondId,
          name: 'Available second',
          slug: 'available-second',
          shortDescription: null,
          salePriceToman: null,
          compareAtPriceToman: null,
          sizeMode: SizeMode.NONE,
          variants: [
            { salePriceToman: 950_000, compareAtPriceToman: null },
            { salePriceToman: 900_000, compareAtPriceToman: 1_000_000 },
          ],
          brand: null,
          categories: [],
          media: [],
        },
        {
          id: availableFirstId,
          name: 'Available first',
          slug: 'available-first',
          shortDescription: null,
          seoCanonicalPath: '/products/available-first-canonical',
          seoNoIndex: true,
          salePriceToman: 800_000,
          compareAtPriceToman: null,
          sizeMode: SizeMode.NONE,
          variants: [],
          brand: null,
          categories: [],
          media: [],
        },
      ]);

    await expect(
      service.listPublicProducts({
        page: 1,
        pageSize: 2,
      }),
    ).resolves.toEqual(
      expect.objectContaining({
        items: [
          expect.objectContaining({
            id: availableFirstId,
            availableQuantity: 1,
            isAvailable: true,
            seoCanonicalPath: '/products/available-first-canonical',
            seoNoIndex: true,
          }),
          expect.objectContaining({
            id: availableSecondId,
            availableQuantity: 3,
            isAvailable: true,
            salePriceToman: 900_000,
            compareAtPriceToman: 1_000_000,
          }),
        ],
        page: 1,
        pageSize: 2,
        total: 3,
        totalPages: 2,
      }),
    );

    expect(prisma.product.findMany).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        where: {
          id: {
            in: [availableFirstId, availableSecondId],
          },
        },
      }),
    );
    expect(prisma.product.findMany.mock.calls[1]?.[0]?.select).toEqual(
      expect.objectContaining({
        seoCanonicalPath: true,
        seoNoIndex: true,
        variants: expect.any(Object),
      }),
    );
  });

  it('uses the ranked database search without loading every product into memory', async () => {
    const productId = '10000000-0000-4000-8000-000000000021';
    prisma.$queryRaw.mockResolvedValue([{ id: productId, availableQuantity: 2n, total: 1n }]);
    prisma.product.findMany.mockResolvedValue([
      {
        id: productId,
        name: 'انگشتر یاقوت',
        slug: 'ruby-ring',
        shortDescription: null,
        salePriceToman: 1_200_000,
        compareAtPriceToman: null,
        sizeMode: SizeMode.NONE,
        brand: null,
        categories: [],
        media: [],
      },
    ]);

    await expect(
      service.listPublicProducts({ q: '  انگشتر‌ ياقوت  ', page: 1, pageSize: 8 }),
    ).resolves.toEqual(
      expect.objectContaining({
        items: [
          expect.objectContaining({ id: productId, availableQuantity: 2, isAvailable: true }),
        ],
        total: 1,
        totalPages: 1,
      }),
    );

    expect(prisma.$queryRaw).toHaveBeenCalledTimes(1);
    expect(prisma.$executeRaw).toHaveBeenCalledWith(expect.anything(), 'other', 0);
    expect(prisma.product.findMany).toHaveBeenCalledTimes(1);
    expect(prisma.product.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: { in: [productId] } } }),
    );
  });

  it('rejects overload and releases the suggestion slot after pending reads finish', async () => {
    let finish: (rows: unknown[]) => void = () => undefined;
    const pending = new Promise<unknown[]>((resolve) => {
      finish = resolve;
    });
    for (let query = 0; query < 9; query++) prisma.$queryRaw.mockImplementationOnce(() => pending);
    const active = Array.from({ length: 3 }, () => service.listPublicProductSuggestions('انگشتر'));
    try {
      await expect(service.listPublicProductSuggestions('گردنبند')).rejects.toMatchObject({
        status: 429,
      });
    } finally {
      finish([]);
      await Promise.all(active);
    }
    prisma.$queryRaw.mockResolvedValueOnce([]).mockResolvedValueOnce([]).mockResolvedValueOnce([]);
    await expect(service.listPublicProductSuggestions('گردنبند')).resolves.toEqual({
      items: [],
      categories: [],
      brands: [],
    });
  });

  it('returns at most eight lightweight ordered product suggestions', async () => {
    const firstId = '10000000-0000-4000-8000-000000000031';
    const secondId = '10000000-0000-4000-8000-000000000032';
    prisma.$queryRaw
      .mockResolvedValueOnce([{ id: firstId }, { id: secondId }])
      .mockResolvedValueOnce([{ id: 'category-1', name: 'انگشتر', slug: 'rings' }])
      .mockResolvedValueOnce([{ id: 'brand-1', name: 'حمیدیان', slug: 'hamidian' }]);
    prisma.product.findMany.mockResolvedValue([
      {
        id: secondId,
        name: 'انگشتر دوم',
        slug: 'second-ring',
        salePriceToman: 900_000,
        compareAtPriceToman: null,
        media: [],
      },
      {
        id: firstId,
        name: 'انگشتر اول',
        slug: 'first-ring',
        salePriceToman: 800_000,
        compareAtPriceToman: 1_000_000,
        media: [
          {
            isPrimary: true,
            altText: 'انگشتر اول',
            media: {
              storageKey: 'products/first.webp',
              mimeType: 'image/webp',
              altText: null,
              width: 600,
              height: 600,
              deletedAt: null,
            },
          },
        ],
      },
    ]);

    await expect(service.listPublicProductSuggestions('انگشتر', 20)).resolves.toEqual({
      items: [
        expect.objectContaining({
          id: firstId,
          primaryMedia: expect.objectContaining({
            url: 'https://media.hamidian.shop/products/first.webp',
          }),
        }),
        expect.objectContaining({ id: secondId, primaryMedia: null }),
      ],
      categories: [{ id: 'category-1', name: 'انگشتر', slug: 'rings' }],
      brands: [{ id: 'brand-1', name: 'حمیدیان', slug: 'hamidian' }],
    });

    expect(prisma.$queryRaw).toHaveBeenCalledTimes(3);
    expect(prisma.product.findMany).toHaveBeenCalledTimes(1);
    expect(prisma.product.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: { in: [firstId, secondId] } }),
        select: expect.not.objectContaining({ variants: expect.anything() }),
      }),
    );
  });

  it('returns matching categories and brands when no product matches', async () => {
    prisma.$queryRaw
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ id: 'category-1', name: 'گردنبند', slug: 'necklaces' }])
      .mockResolvedValueOnce([{ id: 'brand-1', name: 'مارکو', slug: 'marco' }]);

    await expect(service.listPublicProductSuggestions('مارکو')).resolves.toEqual({
      items: [],
      categories: [{ id: 'category-1', name: 'گردنبند', slug: 'necklaces' }],
      brands: [{ id: 'brand-1', name: 'مارکو', slug: 'marco' }],
    });

    expect(prisma.product.findMany).not.toHaveBeenCalled();
  });

  it('does not expose a non-active product through its public slug', async () => {
    prisma.product.findFirst.mockResolvedValue(null);

    await expect(service.getPublicProduct('hidden-product')).rejects.toBeInstanceOf(
      NotFoundException,
    );

    expect(prisma.product.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          slug: 'hidden-product',
          status: ProductStatus.ACTIVE,
          deletedAt: null,
        },
      }),
    );
  });
});
