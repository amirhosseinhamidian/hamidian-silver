import Link from 'next/link';
import { ProductPurchaseWithComplements } from '@/components/cart/product-purchase-with-complements';
import { ProductPurchasePanel } from '@/components/cart/product-purchase-panel';
import { CatalogMedia } from '@/components/catalog/catalog-media';
import { ProductMediaGallery } from '@/components/catalog/product-media-gallery';
import { WishlistButton } from '@/components/wishlist/wishlist-button';
import { productAttributeFeatures } from '@/lib/catalog/product-attribute-presentation';
import { platingPresentation } from '@/lib/plating/presentation';
import type { PublicCatalogProductDetail } from '@/lib/catalog/public-catalog';

type ProductVariant = PublicCatalogProductDetail['variants'][number];

const weightNumber = new Intl.NumberFormat('fa-IR', { maximumFractionDigits: 3 });
const integerNumber = new Intl.NumberFormat('fa-IR');

function variantMeasurementFeatures(
  variants: readonly ProductVariant[],
  measurement: 'weightGrams' | 'lengthMm',
  label: string,
  unit: string,
  singleLabel = label,
): [string, string][] {
  return variants.flatMap((variant, index) => {
    const value = variant[measurement];
    if (value == null) return [];
    const variantLabel =
      variant.name?.trim() ||
      variant.size?.label?.trim() ||
      (variants.length > 1 ? `تنوع ${integerNumber.format(index + 1)}` : null);
    return [
      [
        variantLabel ? `${label} (${variantLabel})` : singleLabel,
        `${weightNumber.format(value)} ${unit}`,
      ],
    ];
  });
}

function isGeneratedProductFeature(key: string, generatedKeys: ReadonlySet<string>): boolean {
  const normalized = key.trim();
  return generatedKeys.has(normalized) || /^وزن(?:\s+تقریبی|\s*\(.+\))?$/.test(normalized);
}

export function ProductDetailContent({
  product,
  devImageSrc,
  initialVariantId,
  preview = false,
}: {
  product: PublicCatalogProductDetail;
  devImageSrc?: string | null;
  initialVariantId?: string;
  preview?: boolean;
}) {
  const publicImages = product.media.filter(
    (media) => media.url && media.mimeType.startsWith('image/'),
  );
  const weightFeatures = variantMeasurementFeatures(
    product.variants,
    'weightGrams',
    'وزن',
    'گرم',
    'وزن تقریبی',
  );
  const lengthFeatures = variantMeasurementFeatures(
    product.variants,
    'lengthMm',
    'طول',
    'میلی‌متر',
  );
  const variantSizes = product.variants
    .map((variant) => variant.size)
    .filter((size) => size !== null);
  const sizeLabels = [...new Set(variantSizes.map(({ label }) => label.trim()).filter(Boolean))];
  const sizeGroup = variantSizes[0]?.group ?? null;
  const sizeFeature =
    sizeLabels.length > 0
      ? [
          !lengthFeatures.length && sizeGroup?.cartLabel?.includes('طول') ? 'طول' : 'سایزبندی',
          sizeLabels.join(' / '),
        ]
      : null;
  const generatedFeatureKeys = new Set([
    'برند',
    'کشور سازنده',
    'سایزبندی',
    'طول',
    'وزن',
    'وزن تقریبی',
    ...lengthFeatures.map(([key]) => key),
    ...(product.defaultPlatingType ? ['نوع آبکاری'] : []),
  ]);
  const features = [
    ...weightFeatures,
    ...lengthFeatures,
    product.brand ? ['برند', product.brand.name] : null,
    product.country ? ['کشور سازنده', product.country.name] : null,
    sizeFeature,
    product.defaultPlatingType
      ? ['نوع آبکاری', platingPresentation(product.defaultPlatingType).label]
      : null,
  ]
    .filter((feature): feature is [string, string] => feature !== null)
    .concat(
      productAttributeFeatures(product.typedAttributes ?? [], product.attributes, (key) =>
        isGeneratedProductFeature(key, generatedFeatureKeys),
      ),
    );
  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1.1fr)_minmax(22rem,0.9fr)] lg:gap-14">
      <section aria-label="رسانه محصول">
        <ProductMediaGallery
          key={product.id}
          productName={product.name}
          media={publicImages}
          fallbackMedia={product.primaryMedia}
          fallbackSrc={devImageSrc}
        />
      </section>

      <section aria-labelledby="product-title" className="lg:pt-2">
        {product.brand ? (
          <Link
            href={preview ? '#product-title' : `/brands/${product.brand.slug}`}
            prefetch={preview ? false : undefined}
            className="inline-flex items-center gap-3 text-[var(--sf-color-ink)]"
          >
            {product.brand.image?.url ? (
              <span className="size-10 overflow-hidden rounded-full bg-[var(--sf-color-surface)]">
                <CatalogMedia
                  media={product.brand.image}
                  alt={`لوگوی ${product.brand.name}`}
                  sizes="40px"
                />
              </span>
            ) : null}
            <span className="flex flex-col gap-0.5">
              <span className="text-[0.68rem] text-[var(--sf-color-subtle)]">برند محصول</span>
              <span className="text-sm font-medium">{product.brand.name}</span>
            </span>
          </Link>
        ) : null}

        <div className="mt-3 flex items-start justify-between gap-3 lg:mt-4">
          <h1
            id="product-title"
            className="min-w-0 break-words text-[1.375rem] font-medium leading-snug lg:text-5xl"
          >
            {product.name}
          </h1>
          {!preview && (
            <WishlistButton
              item={{
                productId: product.id,
                slug: product.slug,
                name: product.name,
                brandName: product.brand?.name ?? null,
                media: product.primaryMedia,
                salePriceToman: product.salePriceToman,
                compareAtPriceToman: product.compareAtPriceToman,
              }}
            />
          )}
        </div>

        {preview ? (
          <ProductPurchasePanel product={product} preview />
        ) : (
          <ProductPurchaseWithComplements
            key={initialVariantId}
            product={product}
            initialVariantId={initialVariantId}
          />
        )}

        {features.length > 0 ? (
          <section
            aria-labelledby="features-title"
            className="mt-10 border-t border-[var(--sf-color-border)] pt-8"
          >
            <h2 id="features-title" className="text-sm font-medium">
              ویژگی‌های محصول
            </h2>
            <dl className="mt-5 divide-y divide-[var(--sf-color-border)] text-sm">
              {features.map(([label, value], index) => (
                <div key={`${label}-${index}`} className="grid grid-cols-[8rem_1fr] gap-4 py-3">
                  <dt className="text-[var(--sf-color-muted)]">{label}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
          </section>
        ) : null}

        {product.description ? (
          <section
            aria-labelledby="description-title"
            className="mt-10 border-t border-[var(--sf-color-border)] pt-8"
          >
            <h2 id="description-title" className="text-sm font-medium">
              توضیحات محصول
            </h2>
            <p className="mt-4 whitespace-pre-line text-sm leading-8 text-[var(--sf-color-muted)]">
              {product.description}
            </p>
          </section>
        ) : null}
        {product.categories.length > 0 ? (
          <div className="mt-7 flex flex-wrap gap-2">
            {product.categories.map((category) => (
              <Link
                key={category.id}
                href={preview ? '#product-title' : `/categories/${category.slug}`}
                prefetch={preview ? false : undefined}
                className="
                border border-[var(--sf-color-border)] px-3 py-2
                text-xs text-[var(--sf-color-muted)]
              "
              >
                {category.name}
              </Link>
            ))}
          </div>
        ) : null}
      </section>
    </div>
  );
}
