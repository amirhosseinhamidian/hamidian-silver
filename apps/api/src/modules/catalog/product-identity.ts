import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client';
import { SeoRedirectEntityType, SupplierProductImportStatus } from '../../generated/prisma/enums';
import type { PrismaService } from '../../infrastructure/database/prisma.service';
import { PRODUCT_SEO_CANONICAL_PATH_PATTERN } from '../seo/seo-validation';
import { normalizeCatalogSearch } from './catalog-search';
import type { ProductIdentityCheckDto, SimilarProductDto } from './dto/product-identity-check.dto';

export const PRODUCT_SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const PRODUCT_SLUG_PATTERN_MESSAGE = 'اسلاگ انگلیسی با حروف کوچک، رقم و خط تیره وارد کنید.';
export const PRODUCT_DUPLICATE_SLUG_MESSAGE = 'اسلاگ محصول قبلاً ثبت شده است.';
export const PRODUCT_RESERVED_SLUG_MESSAGE = 'این اسلاگ به آدرس قبلی محصول دیگری تعلق دارد.';
export const SUPPLIER_DRAFT_IMPORTED_MESSAGE = 'This supplier product draft was already imported.';

export const productUrlPath = (slug: string) => `/products/${slug}`;

export function validateProductSlug(value: string) {
  if (value.length > 220 || !PRODUCT_SLUG_PATTERN.test(value)) {
    throw new BadRequestException(PRODUCT_SLUG_PATTERN_MESSAGE);
  }
}

function isOtherProductRedirect(
  redirect: { entityType: SeoRedirectEntityType; entityId: string } | null,
  productId?: string,
) {
  return Boolean(
    redirect &&
    (redirect.entityType !== SeoRedirectEntityType.PRODUCT || redirect.entityId !== productId),
  );
}

export async function assertProductSlugDoesNotUseAnotherRedirect(
  transaction: Pick<Prisma.TransactionClient, 'seoRedirect' | 'product'>,
  slug: string,
  productId?: string,
) {
  const currentId = productId?.toLowerCase();
  const [owner, redirect] = await Promise.all([
    transaction.product.findUnique({ where: { slug }, select: { id: true } }),
    transaction.seoRedirect.findUnique({
      where: { sourcePath: productUrlPath(slug) },
      select: { entityType: true, entityId: true },
    }),
  ]);
  if (owner && owner.id !== currentId) throw new ConflictException(PRODUCT_DUPLICATE_SLUG_MESSAGE);
  if (isOtherProductRedirect(redirect, currentId)) {
    throw new ConflictException(PRODUCT_RESERVED_SLUG_MESSAGE);
  }
}

export async function resolveProductCanonicalOnSave(
  transaction: Pick<Prisma.TransactionClient, 'seoRedirect'>,
  override: string | null | undefined,
  slug: string,
  previousSlug = slug,
): Promise<string | null | undefined> {
  if (override === undefined) return undefined;
  const path = override?.trim();
  if (!path) return null;
  if (
    path === productUrlPath(slug) ||
    path === productUrlPath(previousSlug) ||
    path === `${productUrlPath(slug)}/` ||
    path === `${productUrlPath(previousSlug)}/`
  ) {
    return null;
  }
  if (!PRODUCT_SEO_CANONICAL_PATH_PATTERN.test(path)) {
    throw new BadRequestException('مسیر Canonical محصول معتبر نیست.');
  }
  const redirect = await transaction.seoRedirect.findUnique({
    where: { sourcePath: path.replace(/\/$/, '') },
    select: { destinationPath: true, entityType: true },
  });
  const destination = redirect?.destinationPath;
  return redirect?.entityType === SeoRedirectEntityType.PRODUCT &&
    destination &&
    PRODUCT_SEO_CANONICAL_PATH_PATTERN.test(destination)
    ? destination === productUrlPath(slug) || destination === productUrlPath(previousSlug)
      ? null
      : destination
    : path;
}

export async function retargetProductCanonicalReferences(
  transaction: Pick<Prisma.TransactionClient, 'seoRedirect' | 'product'>,
  productId: string,
  slug: string,
) {
  const aliases = await transaction.seoRedirect.findMany({
    where: { entityId: productId, entityType: SeoRedirectEntityType.PRODUCT },
    select: { sourcePath: true },
  });
  if (aliases.length === 0) return;
  const matchingPaths = aliases.flatMap(({ sourcePath }) => [sourcePath, `${sourcePath}/`]);
  // An old self-canonical may name an earlier redirect alias.
  await transaction.product.updateMany({
    where: { id: productId, seoCanonicalPath: { in: matchingPaths } },
    data: { seoCanonicalPath: null },
  });
  await transaction.product.updateMany({
    where: { id: { not: productId }, deletedAt: null, seoCanonicalPath: { in: matchingPaths } },
    data: { seoCanonicalPath: productUrlPath(slug) },
  });
}

export async function checkProductIdentity(prisma: PrismaService, input: ProductIdentityCheckDto) {
  const productId = input.productId?.toLowerCase();
  let slug = input.slug.trim();
  const name = input.name.trim();
  if (!name) throw new BadRequestException('نام محصول را وارد کنید.');
  if (productId) {
    const current = await prisma.product.findFirst({
      where: { id: productId, deletedAt: null },
      select: { id: true, slug: true },
    });
    if (!current) throw new NotFoundException('Product was not found.');
    if (input.slug === current.slug) slug = current.slug;
    else if (slug !== current.slug) validateProductSlug(slug);
  } else {
    validateProductSlug(slug);
  }
  const skus = [...new Set(input.skus?.map((sku) => sku.trim()).filter(Boolean))];
  const omitCurrent = productId ? { not: productId } : undefined;
  const omitCurrentSql = productId
    ? Prisma.sql`AND product.id <> ${productId}::uuid`
    : Prisma.empty;
  const nameIsSearchable = /[\p{L}\p{N}]/u.test(normalizeCatalogSearch(name));
  const [similarProducts, slugOwner, redirect, skuOwners, draft] = await Promise.all([
    nameIsSearchable
      ? prisma.$queryRaw<SimilarProductDto[]>`
      WITH input AS (SELECT normalize_fa_search(${name}) AS name),
      candidates AS (
        SELECT product.id, product.name, product.slug, product.status::text AS status,
          normalize_fa_search(product.name) = input.name AS exact,
          round(100 * similarity(normalize_fa_search(product.name), input.name))::integer AS score
        FROM products AS product CROSS JOIN input
        WHERE product."deletedAt" IS NULL ${omitCurrentSql}
          AND (normalize_fa_search(product.name) = input.name
            OR (length(input.name) >= 5
              AND normalize_fa_search(product.name) % input.name
              AND similarity(normalize_fa_search(product.name), input.name) >= 0.58))
      )
      SELECT id, name, slug, status, exact, CASE WHEN exact THEN 100 ELSE score END AS score
      FROM candidates ORDER BY exact DESC, score DESC, id LIMIT 5
    `
      : [],
    prisma.product.findFirst({ where: { slug, id: omitCurrent }, select: { id: true } }),
    prisma.seoRedirect.findUnique({
      where: { sourcePath: productUrlPath(slug) },
      select: { entityType: true, entityId: true },
    }),
    skus.length
      ? prisma.productVariant.findMany({
          where: { sku: { in: skus }, productId: omitCurrent },
          select: { sku: true },
        })
      : [],
    input.supplierImportDraftId
      ? prisma.supplierProductImportDraft.findUnique({
          where: { id: input.supplierImportDraftId.toLowerCase() },
          select: { productId: true, status: true },
        })
      : null,
  ]);
  return {
    similarProducts,
    slugConflict: Boolean(slugOwner || isOtherProductRedirect(redirect, productId)),
    conflictingSkus: skuOwners.map(({ sku }) => sku).sort(),
    supplierConflict: Boolean(
      draft &&
      draft.productId !== productId &&
      (draft.productId || draft.status === SupplierProductImportStatus.IMPORTED),
    ),
  };
}
