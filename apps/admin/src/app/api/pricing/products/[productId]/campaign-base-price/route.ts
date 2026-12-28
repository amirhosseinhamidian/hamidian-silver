import { isCampaignId } from '@/lib/campaigns/campaign-model';
import { forwardPricingMutation } from '@/lib/pricing/pricing-bff';

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ productId: string }> },
) {
  const { productId } = await params;
  if (!isCampaignId(productId))
    return Response.json({ message: 'Invalid product ID.' }, { status: 400 });
  return forwardPricingMutation(
    request,
    `/api/v1/pricing/products/${productId}/campaign-base-price`,
  );
}
