import { getPublicCatalogProduct } from '@/lib/catalog/public-catalog';

const headers = { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' };

export async function GET(_request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  if (!slug || slug.length > 220) return Response.json(null, { status: 400, headers });
  try {
    const product = await getPublicCatalogProduct(slug, true);
    if (!product) return Response.json(null, { status: 404, headers });
    const variants = product.variants.flatMap((variant) => {
      const availableQuantity = variant.checkoutAvailableQuantity ?? 0;
      return availableQuantity > 0 && (variant.salePriceToman ?? product.salePriceToman) !== null
        ? [{ ...variant, availableQuantity, isAvailable: true }]
        : [];
    });
    if (!variants.length) return Response.json(null, { status: 404, headers });
    return Response.json({ ...product, variants }, { headers });
  } catch {
    return Response.json(null, { status: 502, headers });
  }
}
