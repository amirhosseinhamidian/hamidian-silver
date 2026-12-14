import { CAMPAIGN_PARAMETERS } from '@/lib/analytics/campaign-parameters';
import { maxCatalogFacetPage, readCatalogFacetPage } from '@/lib/catalog/catalog-pagination';

export type StorefrontSeoRoutePolicy = Readonly<{
  canonicalPath: string;
  follow: boolean;
  index: boolean;
  reason: 'public-page' | 'catalog-page' | 'catalog-variant' | 'private-page' | 'unknown-page';
}>;

const PUBLIC_STATIC_ROUTES = new Set([
  '/',
  '/about',
  '/brands',
  '/categories',
  '/contact',
  '/faq',
  '/guide',
  '/privacy',
  '/services',
  '/size-guide',
  '/terms',
]);

const PRIVATE_ROUTE_PREFIXES = ['/account', '/api', '/cart', '/checkout', '/payment', '/wishlist'];
function normalizePathname(pathname: string): string {
  const withLeadingSlash = pathname.startsWith('/') ? pathname : `/${pathname}`;
  const withoutTrailingSlash = withLeadingSlash.replace(/\/+$/, '');
  return withoutTrailingSlash || '/';
}

function isRouteOrChild(pathname: string, prefix: string): boolean {
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

function isCatalogDocument(pathname: string): boolean {
  if (pathname === '/products') return true;
  return /^\/(?:products|categories|brands)\/[^/]+$/.test(pathname);
}

function isGuideDocument(pathname: string): boolean {
  return pathname === '/guide' || /^\/guide\/[^/]+$/.test(pathname);
}

function activeEntries(searchParams: URLSearchParams): Array<readonly [string, string]> {
  return [...searchParams.entries()].filter(([, value]) => value.trim().length > 0);
}

function canonicalPage(searchParams: URLSearchParams): number | null {
  const rawPage = searchParams.get('page');
  if (!rawPage || !/^\d+$/.test(rawPage)) return null;
  const page = Number(rawPage);
  return Number.isSafeInteger(page) && page > 1 ? page : null;
}

function withPage(pathname: string, page: number | null): string {
  return page ? `${pathname}?page=${page}` : pathname;
}

export function resolveStorefrontSeoRoutePolicy(
  pathname: string,
  searchParams: URLSearchParams = new URLSearchParams(),
): StorefrontSeoRoutePolicy {
  const normalizedPath = normalizePathname(pathname);

  if (normalizedPath === '/gift-finder') {
    const index = searchParams.size === 0;
    return {
      canonicalPath: normalizedPath,
      index,
      follow: true,
      reason: index ? 'public-page' : 'catalog-variant',
    };
  }

  if (PRIVATE_ROUTE_PREFIXES.some((prefix) => isRouteOrChild(normalizedPath, prefix))) {
    return {
      canonicalPath: normalizedPath,
      index: false,
      follow: false,
      reason: 'private-page',
    };
  }

  if (/^\/campaigns\/[a-z0-9]+(?:-[a-z0-9]+)*$/.test(normalizedPath)) {
    const page = canonicalPage(searchParams);
    const boundedPage =
      page !== null && page <= 1000 && searchParams.getAll('page').length === 1 ? page : null;
    return {
      canonicalPath: withPage(normalizedPath, boundedPage),
      index: [...searchParams.keys()].every((key) => CAMPAIGN_PARAMETERS.has(key.toLowerCase())),
      follow: true,
      reason: 'public-page',
    };
  }

  const catalogDocument = isCatalogDocument(normalizedPath);
  if (catalogDocument || isGuideDocument(normalizedPath)) {
    const isListing = catalogDocument
      ? !normalizedPath.startsWith('/products/')
      : normalizedPath === '/guide';
    const catalogListing = catalogDocument && isListing;
    const entries = catalogListing ? [...searchParams.entries()] : activeEntries(searchParams);
    const requestedPage = catalogListing
      ? readCatalogFacetPage(searchParams.getAll('page'))
      : canonicalPage(searchParams);
    const page =
      isListing &&
      requestedPage !== null &&
      requestedPage > 1 &&
      (!catalogListing || requestedPage <= maxCatalogFacetPage)
        ? requestedPage
        : null;
    const rawPage = searchParams.get('page')?.trim();
    const invalidPage = catalogListing
      ? searchParams.has('page') && page === null
      : Boolean(rawPage && rawPage !== '1' && page === null);
    const hasVariant = isListing
      ? entries.some(([key]) => key !== 'page') || invalidPage
      : entries.length > 0;
    const hasCatalogParameters = entries.some(
      ([key]) => key !== 'page' && !CAMPAIGN_PARAMETERS.has(key.toLowerCase()),
    );

    return {
      canonicalPath: withPage(normalizedPath, hasCatalogParameters ? null : page),
      index: !hasVariant,
      follow: true,
      reason: hasVariant ? 'catalog-variant' : catalogDocument ? 'catalog-page' : 'public-page',
    };
  }

  if (PUBLIC_STATIC_ROUTES.has(normalizedPath)) {
    return {
      canonicalPath: normalizedPath,
      index: true,
      follow: true,
      reason: 'public-page',
    };
  }

  return {
    canonicalPath: normalizedPath,
    index: false,
    follow: false,
    reason: 'unknown-page',
  };
}
