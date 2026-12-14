'use client';

import { useState } from 'react';
import { ProductPurchasePanel } from './product-purchase-panel';
import { ComplementRecommendations } from '@/components/catalog/complement-recommendations';
import type { PublicCatalogProductDetail } from '@/lib/catalog/public-catalog';

export function ProductPurchaseWithComplements({
  product,
  initialVariantId,
}: {
  product: PublicCatalogProductDetail;
  initialVariantId?: string;
}) {
  const [added, setAdded] = useState(false);
  return (
    <>
      <ProductPurchasePanel
        product={product}
        initialVariantId={initialVariantId}
        onAdded={() => setAdded(true)}
      />
      {added ? (
        <ComplementRecommendations
          placement="added_complements"
          sources={[product.slug]}
          confirmation={{ name: product.name, dismiss: () => setAdded(false) }}
        />
      ) : null}
    </>
  );
}
