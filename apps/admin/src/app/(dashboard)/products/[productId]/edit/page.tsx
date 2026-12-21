import { loadProductSourcing } from '@/lib/suppliers/suppliers-data';
import { notFound } from 'next/navigation';

import { ProductForm } from '@/components/products/product-form';
import { ProductMediaManager } from '@/components/products/product-media-manager';
import { ProductPublicationReport } from '@/components/products/product-publication-report';
import { ProductStatusActions } from '@/components/products/product-status-actions';
import { ProductMerchandisingForm } from '@/components/products/product-merchandising-form';
import { ProductVariantManager } from '@/components/products/product-variant-manager';
import { Badge } from '@/components/ui/badge';
import { ButtonLink } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { requireAdminSession } from '@/lib/auth/session';
import {
  loadAttributeDefinitions,
  loadProductForm,
  loadProductGiftOptions,
  loadProductMerchandising,
  loadProductPublicationQuality,
  loadProductTypedAttributes,
} from '@/lib/catalog/catalog-data';
import { loadProductInventoryAccess } from '@/lib/inventory/inventory-data';
import { formatAdminInteger } from '@/lib/presentation/formatters';

type EditProductPageProps = Readonly<{ params: Promise<{ productId: string }> }>;

export const dynamic = 'force-dynamic';

export default async function EditProductPage({ params }: EditProductPageProps) {
  const { productId } = await params;
  const user = await requireAdminSession({
    permissions: ['catalog.write'],
    returnTo: `/products/${productId}/edit`,
  });
  const [
    data,
    attributes,
    definitions,
    merchandising,
    gift,
    inventory,
    publication,
    productSourcing,
  ] = await Promise.all([
    loadProductForm(productId),
    loadProductTypedAttributes(productId, true),
    loadAttributeDefinitions(),
    loadProductMerchandising(productId),
    loadProductGiftOptions(),
    loadProductInventoryAccess(user.permissions),
    loadProductPublicationQuality(productId),
    user.permissions.includes('pricing.read') ? loadProductSourcing(productId) : undefined,
  ]);
  if (!data?.product) notFound();

  return (
    <main className="admin-container py-6 sm:py-8 lg:py-10">
      <header>
        <Badge tone="info">مرحله {formatAdminInteger(7)}</Badge>
        <h1 className="mt-3 text-2xl font-black sm:text-3xl">ویرایش {data.product.name}</h1>
        <p className="mt-2 text-sm leading-6 text-[var(--admin-color-muted)]">
          اطلاعات کاتالوگ و قیمت محصول را به‌روزرسانی کنید.
        </p>
        {data.product.kind !== 'WATCH' ? (
          <ButtonLink
            href={`/products/new?duplicateFrom=${data.product.id}`}
            variant="outline"
            className="mt-4"
          >
            تکثیر محصول
          </ButtonLink>
        ) : null}
      </header>
      <Card
        title="آمادگی انتشار"
        className="mt-6"
        action={
          data.product.status !== 'ACTIVE' && data.product.kind !== 'WATCH' ? (
            <ProductStatusActions
              productId={productId}
              productName={data.product.name}
              status={data.product.status}
            />
          ) : null
        }
      >
        {publication.data ? (
          <ProductPublicationReport
            quality={publication.data}
            existing
            active={data.product.status === 'ACTIVE'}
          />
        ) : (
          <p role="status" className="text-sm">
            وضعیت تکمیل محصول دریافت نشد.
          </p>
        )}
      </Card>
      <div className="mt-6" id="product-publication-gallery" tabIndex={-1}>
        <ProductMediaManager
          productId={data.product.id}
          productName={data.product.name}
          media={data.product.media}
        />
      </div>
      <div id="product-publication-variants" tabIndex={-1}>
        <ProductVariantManager product={data.product} sizes={data.sizes} inventory={inventory} />
      </div>
      <ProductForm
        data={data}
        mode="edit"
        allowStorefrontPreview={user.permissions.includes('catalog.read')}
        productSourcing={productSourcing}
        canEditSourcing={user.permissions.includes('pricing.write')}
        attributeDefinitions={definitions.data ?? []}
        initialTypedAttributes={attributes.data ?? []}
        giftOptions={gift.data}
        attributesFailed={definitions.failed || attributes.failed}
      />
      <ProductMerchandisingForm
        productId={productId}
        settings={merchandising.data}
        published={data.product.status === 'ACTIVE'}
      />
    </main>
  );
}
