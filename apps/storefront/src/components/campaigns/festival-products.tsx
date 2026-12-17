'use client';

import type { components } from '@hamidian/contracts';
import Link from 'next/link';
import { useState } from 'react';
import { CatalogProductCard } from '@/components/catalog/catalog-product-card';
import { CatalogProductGrid } from '@/components/catalog/catalog-product-grid';
import {
  campaignFilterParams,
  campaignPageHref,
  hasCampaignFilters,
  type CampaignFilters,
} from '@/lib/campaigns/campaign-filters';
import { parseCatalogFacetFilters } from '@/lib/catalog/catalog-filter-state';
import { maxCatalogFacetPage } from '@/lib/catalog/catalog-pagination';

type Products = components['schemas']['PublicCatalogProductListDto'];
const number = new Intl.NumberFormat('fa-IR');
const catalogFilters = parseCatalogFacetFilters({});
const productGrid = 'grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-4';

export function FestivalProducts({
  products,
  slug,
  group = {},
  preview = false,
}: {
  products: Products;
  slug: string;
  group?: Pick<CampaignFilters, 'scopeCategory' | 'maxPriceToman'>;
  preview?: boolean;
}) {
  const [autoLoad, setAutoLoad] = useState(true);
  const pathname = `/campaigns/${slug}`;
  const totalPages = Math.min(products.totalPages, maxCatalogFacetPage);
  const query = campaignFilterParams(group).toString();
  const grouped = hasCampaignFilters(group);
  const stopAutoLoad = () => setAutoLoad(false);
  const linkStyle = 'inline-flex min-h-11 items-center underline underline-offset-4';

  if (preview) {
    return products.items.length ? (
      <ul className={`grid ${productGrid}`}>
        {products.items.map((product) => (
          <CatalogProductCard key={product.id} product={product} variant="festival" preview />
        ))}
      </ul>
    ) : (
      <p>محصولی مطابق تنظیمات فعلی مجموعه وجود ندارد.</p>
    );
  }

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-x-4 text-sm">
        <p>{number.format(products.total)} محصول</p>
        <div className="flex flex-wrap gap-x-4">
          {grouped && (
            <Link href={`${pathname}#campaign-products`} className={linkStyle}>
              بازگشت به همهٔ محصولات جشنواره
            </Link>
          )}
          {products.page < totalPages && (
            <button type="button" className={linkStyle} onClick={() => setAutoLoad((on) => !on)}>
              {autoLoad ? 'توقف بارگذاری خودکار' : 'فعال کردن بارگذاری خودکار'}
            </button>
          )}
          <a href="#storefront-footer" className={linkStyle} onClick={stopAutoLoad}>
            رفتن به پاورقی فروشگاه
          </a>
        </div>
      </div>
      {products.items.length ? (
        <>
          <CatalogProductGrid
            cardVariant="festival"
            filters={catalogFilters}
            initialProducts={{ ...products, totalPages }}
            paginationPath={pathname}
            campaignRequest={{ pathname: `/api/campaigns/${slug}/products`, query }}
            autoLoad={autoLoad}
            className={productGrid}
          />
          {totalPages > 1 && (
            <nav
              id="campaign-list-end"
              tabIndex={-1}
              aria-label="صفحات مجموعه"
              className="mt-6 flex scroll-mt-24 flex-wrap items-center justify-center gap-4 text-sm"
            >
              {products.page > 1 && (
                <a
                  href={campaignPageHref(pathname, group, products.page - 1)}
                  rel={grouped ? 'nofollow' : undefined}
                  className={linkStyle}
                >
                  صفحهٔ قبل
                </a>
              )}
              <span>صفحهٔ {number.format(products.page)}</span>
              {products.page < totalPages && (
                <a
                  href={campaignPageHref(pathname, group, products.page + 1)}
                  rel={grouped ? 'nofollow' : undefined}
                  className={linkStyle}
                >
                  صفحهٔ بعد
                </a>
              )}
            </nav>
          )}
        </>
      ) : (
        <p className="rounded-xl border border-current/20 p-5">
          {grouped
            ? 'در این گروه محصول قابل خریدی وجود ندارد.'
            : 'در حال حاضر محصول قابل خریدی در جشنواره وجود ندارد.'}
        </p>
      )}
    </>
  );
}
