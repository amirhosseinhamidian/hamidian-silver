import { describe, expect, it } from 'vitest';

import {
  buildSupplierImportsHref,
  parseSupplierImportDraftPage,
  parseSupplierImportFilters,
  parseSupplierImportDrafts,
  parseSupplierImportSources,
  parseSupplierCrawlRuns,
  parseSupplierCrawlRunPage,
  parseSupplierCrawlSchedules,
  parseSupplierCatalogCategories,
  parseSupplierSourceChanges,
  parseSupplierSourceCategories,
} from '@/lib/supplier-imports/supplier-imports-model';

describe('supplier imports model', () => {
  it.each([
    ['bsj-silver', 'بی‌اس‌جی', 'BSJ', true],
    ['saatyek-watch', 'ساعت یک', 'SAATYEK', false],
  ] as const)(
    'checks %s availability and preserves its latest run',
    (adapterKey, name, code, supported) => {
      expect(
        parseSupplierImportSources([
          {
            id: 'source-1',
            name: 'سایت اصلی',
            baseUrl:
              adapterKey === 'saatyek-watch' ? 'https://saatyek.com/' : 'https://bsjsilver.com/',
            hostname: adapterKey === 'saatyek-watch' ? 'saatyek.com' : 'bsjsilver.com',
            adapterKey,
            supplier: { name, code },
            crawlRuns: [{ status: 'SUCCEEDED', createdAt: '2026-09-27T10:00:00.000Z' }],
          },
        ])?.[0],
      ).toEqual(
        expect.objectContaining({
          supported,
          supplierName: name,
          lastRunStatus: 'SUCCEEDED',
        }),
      );
    },
  );

  it('keeps an unknown adapter out of crawl operations', () => {
    expect(
      parseSupplierImportSources([
        {
          id: 'source-1',
          name: 'سایت آزمایشی',
          baseUrl: 'https://supplier.example/',
          hostname: 'supplier.example',
          adapterKey: 'unknown-adapter',
          supplier: { name: 'تأمین‌کننده آزمایشی', code: 'TEST' },
          crawlRuns: [],
        },
      ])?.[0],
    ).toEqual(expect.objectContaining({ supported: false }));
  });

  it.each([
    [true, 'category-1'],
    [false, null],
  ] as const)(
    'uses only an active supplier category mapping (%s)',
    (isActive, catalogCategoryId) => {
      expect(
        parseSupplierImportDrafts([
          {
            id: 'draft-1',
            sourceProductKey: '10611820',
            sourceUrl: 'https://bsjsilver.com/product/10611820-item',
            sourceSku: '10611820',
            title: 'دستبند نقره',
            description: null,
            sourceCategory: 'دستبند',
            sourceCategoryRecord: { catalogCategoryId: 'category-1', isActive },
            supplierRetailPriceToman: 24_638_000,
            weightGrams: '13.780',
            attributes: [{ key: 'نوع آبکاری', value: 'رادیوم' }],
            imageUrls: ['https://bsjsilver.com/images/item.jpg'],
            status: 'PENDING_REVIEW',
            lastCrawledAt: '2026-09-27T10:00:00.000Z',
            updatedAt: '2026-09-27T10:00:00.000Z',
            supplierSource: {
              id: 'source-1',
              name: 'سایت اصلی',
              hostname: 'bsjsilver.com',
              supplier: { name: 'بی‌اس‌جی', code: 'BSJ' },
            },
            reviewedBy: null,
          },
        ])?.[0],
      ).toEqual(
        expect.objectContaining({
          supplierRetailPriceToman: 24_638_000,
          catalogCategoryId,
          weightGrams: 13.78,
          status: 'PENDING_REVIEW',
        }),
      );
    },
  );

  it('rejects malformed draft records', () => {
    expect(parseSupplierImportDrafts([{ id: 'draft-1' }])).toBeNull();
  });

  it('parses the catalog product linked to an imported draft', () => {
    const parsed = parseSupplierImportDrafts([
      {
        id: 'draft-1',
        sourceProductKey: '10611820',
        sourceUrl: 'https://bsjsilver.com/product/10611820-item',
        title: 'دستبند نقره',
        attributes: [],
        imageUrls: [],
        status: 'IMPORTED',
        importedAt: '2026-09-28T06:30:00.000Z',
        lastCrawledAt: '2026-09-28T06:00:00.000Z',
        updatedAt: '2026-09-28T06:30:00.000Z',
        supplierSource: {
          id: 'source-1',
          name: 'سایت اصلی',
          hostname: 'bsjsilver.com',
          supplier: { name: 'بی‌اس‌جی', code: 'BSJ' },
        },
        product: {
          id: 'product-1',
          name: 'دستبند نقره',
          slug: 'silver-bracelet',
          status: 'DRAFT',
        },
      },
    ])?.[0];

    expect(parsed).toEqual(
      expect.objectContaining({
        status: 'IMPORTED',
        importedAt: '2026-09-28T06:30:00.000Z',
        product: expect.objectContaining({ id: 'product-1', slug: 'silver-bracelet' }),
      }),
    );
  });

  it('parses supplier categories and bulk crawl progress', () => {
    expect(
      parseSupplierSourceCategories([
        {
          id: 'category-1',
          supplierSourceId: 'source-1',
          externalKey: '12',
          name: 'دستبند',
          url: 'https://bsjsilver.com/product/category/12-bracelet',
          catalogCategoryId: 'catalog-1',
          catalogCategory: { id: 'catalog-1', name: 'دستبند نقره' },
        },
      ])?.[0],
    ).toEqual(
      expect.objectContaining({
        catalogCategoryId: 'catalog-1',
        catalogCategoryName: 'دستبند نقره',
      }),
    );
    expect(
      parseSupplierCrawlRuns([
        {
          id: 'run-1',
          supplierSourceId: 'source-1',
          scope: 'SCHEDULED',
          status: 'RUNNING',
          requestedLimit: 100,
          currentPage: 2,
          discoveredCount: 20,
          succeededCount: 12,
          failedCount: 1,
          skippedCount: 7,
          stopAtKnown: false,
          createdAt: '2026-09-27T10:00:00.000Z',
          supplierSource: { name: 'سایت اصلی', supplier: { name: 'بی‌اس‌جی' } },
          category: { name: 'دستبند' },
          schedule: { categoryIds: ['category-1'] },
          issues: [
            {
              id: 'issue-1',
              sourceUrl: 'https://bsjsilver.com/product/broken',
              errorMessage: 'دریافت محصول ناموفق بود.',
              createdAt: '2026-09-27T10:05:00.000Z',
            },
          ],
        },
      ])?.[0],
    ).toEqual(
      expect.objectContaining({
        status: 'RUNNING',
        succeededCount: 12,
        isScheduled: true,
        scheduledCategoryIds: ['category-1'],
        issues: [expect.objectContaining({ id: 'issue-1' })],
      }),
    );
  });

  it('parses catalog categories and unacknowledged supplier changes', () => {
    expect(parseSupplierCatalogCategories([{ id: 'catalog-1', name: 'دستبند نقره' }])).toEqual([
      { id: 'catalog-1', name: 'دستبند نقره' },
    ]);

    expect(
      parseSupplierSourceChanges([
        {
          id: 'change-1',
          type: 'PRICE',
          previousValue: '1000000',
          newValue: '1200000',
          createdAt: '2026-09-28T10:00:00.000Z',
          draft: {
            id: 'draft-1',
            title: 'دستبند نقره',
            sourceUrl: 'https://bsjsilver.com/product/10611820-item',
            product: { id: 'product-1', name: 'دستبند سایت' },
            supplierSource: { supplier: { name: 'بی‌اس‌جی' } },
          },
        },
      ]),
    ).toEqual([
      expect.objectContaining({
        id: 'change-1',
        productId: 'product-1',
        productName: 'دستبند سایت',
      }),
    ]);
  });

  it('parses server-side draft and crawl history pages', () => {
    const draftPayload = {
      items: [
        {
          id: 'draft-1',
          sourceProductKey: '10611820',
          sourceUrl: 'https://bsjsilver.com/product/10611820-item',
          title: 'دستبند نقره',
          attributes: [],
          imageUrls: [],
          status: 'PENDING_REVIEW',
          lastCrawledAt: '2026-09-27T10:00:00.000Z',
          updatedAt: '2026-09-27T10:00:00.000Z',
          supplierSource: {
            id: 'source-1',
            name: 'سایت اصلی',
            hostname: 'bsjsilver.com',
            supplier: { name: 'بی‌اس‌جی', code: 'BSJ' },
          },
        },
      ],
      total: 30,
      page: 2,
      pageSize: 12,
      totalPages: 3,
    };
    expect(parseSupplierImportDraftPage(draftPayload)).toEqual(
      expect.objectContaining({ total: 30, page: 2, pageSize: 12 }),
    );

    expect(
      parseSupplierCrawlRunPage({
        items: [],
        total: 0,
        page: 1,
        pageSize: 10,
        totalPages: 1,
      }),
    ).toEqual({ items: [], total: 0, page: 1, pageSize: 10, totalPages: 1 });
  });

  it('normalizes import filters and preserves them in pagination links', () => {
    const filters = parseSupplierImportFilters({
      status: 'REVIEWED',
      page: '3',
      pageSize: '48',
      crawlView: 'history',
      historyPage: '2',
      historyPageSize: '25',
    });
    expect(filters).toEqual(
      expect.objectContaining({
        status: 'REVIEWED',
        page: 3,
        pageSize: 48,
        showHistory: true,
        historyPage: 2,
      }),
    );
    expect(buildSupplierImportsHref(filters, { page: 4 })).toContain('page=4');
    expect(buildSupplierImportsHref(filters, { page: 4 })).toContain('crawlView=history');
  });

  it('parses crawl schedules and their latest run', () => {
    expect(
      parseSupplierCrawlSchedules([
        {
          id: 'schedule-1',
          supplierSourceId: 'source-1',
          categoryIds: ['category-1'],
          isEnabled: true,
          timeOfDay: '02:00',
          timezone: 'Asia/Tehran',
          requestedLimit: 100,
          stopAtKnown: true,
          monitorKnownProducts: true,
          maxRetries: 2,
          retryDelayMinutes: 15,
          nextRunAt: '2026-09-29T22:30:00.000Z',
          crawlRuns: [
            {
              id: 'run-1',
              status: 'SUCCEEDED',
              createdAt: '2026-09-28T22:30:00.000Z',
              finishedAt: '2026-09-28T22:40:00.000Z',
            },
          ],
        },
      ])?.[0],
    ).toEqual(
      expect.objectContaining({
        supplierSourceId: 'source-1',
        isEnabled: true,
        categoryIds: ['category-1'],
        monitorKnownProducts: true,
        lastRun: expect.objectContaining({ status: 'SUCCEEDED' }),
      }),
    );
  });
});
