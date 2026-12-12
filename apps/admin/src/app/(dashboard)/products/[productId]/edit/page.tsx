import { notFound } from 'next/navigation';

import { ProductForm } from '@/components/products/product-form';
import { ProductMediaManager } from '@/components/products/product-media-manager';
import { ProductMerchandisingForm } from '@/components/products/product-merchandising-form';
import { ProductVariantManager } from '@/components/products/product-variant-manager';
import { Badge } from '@/components/ui/badge';
import { ButtonLink } from '@/components/ui/button';
import { requireAdminSession } from '@/lib/auth/session';
import {
  loadAttributeDefinitions,
  loadProductForm,
  loadProductGiftOptions,
  loadProductMerchandising,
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
  const [data, attributes, definitions, merchandising, gift, inventory] = await Promise.all([
    loadProductForm(productId),
    loadProductTypedAttributes(productId, true),
    loadAttributeDefinitions(),
    loadProductMerchandising(productId),
    loadProductGiftOptions(),
    loadProductInventoryAccess(user.permissions),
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
      <div className="mt-6">
        <ProductMediaManager
          productId={data.product.id}
          productName={data.product.name}
          media={data.product.media}
        />
      </div>
      <ProductVariantManager product={data.product} sizes={data.sizes} inventory={inventory} />
      <ProductForm
        data={data}
        mode="edit"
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
