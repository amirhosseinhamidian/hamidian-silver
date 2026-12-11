import { notFound } from 'next/navigation';

import { ProductForm } from '@/components/products/product-form';
import { ProductTypedAttributes } from '@/components/catalog-attributes/product-typed-attributes';
import { ProductMediaManager } from '@/components/products/product-media-manager';
import { ProductMerchandisingForm } from '@/components/products/product-merchandising-form';
import { ProductVariantManager } from '@/components/products/product-variant-manager';
import { Badge } from '@/components/ui/badge';
import { requireAdminSession } from '@/lib/auth/session';
import {
  loadAttributeDefinitions,
  loadProductForm,
  loadProductMerchandising,
  loadProductTypedAttributes,
} from '@/lib/catalog/catalog-data';
import { isGiftAttribute } from '@/lib/catalog/catalog-attribute-model';
import { formatAdminInteger } from '@/lib/presentation/formatters';

type EditProductPageProps = Readonly<{ params: Promise<{ productId: string }> }>;

export const dynamic = 'force-dynamic';

export default async function EditProductPage({ params }: EditProductPageProps) {
  const { productId } = await params;
  await requireAdminSession({
    permissions: ['catalog.write'],
    returnTo: `/products/${productId}/edit`,
  });
  const [data, attributes, definitions, merchandising] = await Promise.all([
    loadProductForm(productId),
    loadProductTypedAttributes(productId, true),
    loadAttributeDefinitions(),
    loadProductMerchandising(productId),
  ]);
  if (!data?.product) notFound();
  const giftAttributes = (attributes.data ?? []).filter(({ definition }) =>
    isGiftAttribute(definition.code),
  );

  return (
    <main className="admin-container py-6 sm:py-8 lg:py-10">
      <header>
        <Badge tone="info">مرحله {formatAdminInteger(7)}</Badge>
        <h1 className="mt-3 text-2xl font-black sm:text-3xl">ویرایش {data.product.name}</h1>
        <p className="mt-2 text-sm leading-6 text-[var(--admin-color-muted)]">
          اطلاعات کاتالوگ و قیمت محصول را به‌روزرسانی کنید.
        </p>
      </header>
      <div className="mt-6">
        <ProductMediaManager
          productId={data.product.id}
          productName={data.product.name}
          media={data.product.media}
        />
      </div>
      <ProductVariantManager product={data.product} sizes={data.sizes} />
      <ProductForm
        data={data}
        mode="edit"
        attributeDefinitions={definitions.data ?? []}
        initialTypedAttributes={attributes.data ?? []}
        attributesFailed={definitions.failed || attributes.failed}
      />
      <ProductMerchandisingForm
        productId={productId}
        settings={merchandising.data}
        published={data.product.status === 'ACTIVE'}
      />
      {giftAttributes.length > 0 ? (
        <ProductTypedAttributes
          productId={productId}
          items={giftAttributes}
          failed={attributes.failed}
        />
      ) : null}
    </main>
  );
}
