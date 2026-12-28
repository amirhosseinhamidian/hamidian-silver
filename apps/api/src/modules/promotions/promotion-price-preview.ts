import { BadRequestException } from '@nestjs/common';
import type { Campaign, CampaignPromotion, Prisma } from '../../generated/prisma/client';
import { effectiveCampaignPrice, hasValidCampaignBase } from '../pricing/campaign-base-price';
import type { CampaignBatchPriceItemDto, PromotionPriceAdjustmentDto } from './dto/promotion.dto';
import { isPromotionTarget } from './promotion-engine';
import { percentagePriceFromBase } from './promotion-engine-v2';
import { selectCatalogPromotion, type CatalogPromotionCandidate } from './promotion-presentation';
import {
  isV2PromotionTarget,
  resolveV2SpecialPrice,
  type V2PricingPolicy,
} from './promotion-v2-policy';

export const productPricePreviewSelect = {
  id: true,
  slug: true,
  name: true,
  status: true,
  salePriceToman: true,
  campaignBasePriceToman: true,
  categories: {
    where: { category: { isActive: true, deletedAt: null } },
    select: { categoryId: true },
  },
  variants: {
    where: { deletedAt: null },
    orderBy: { sku: 'asc' },
    select: {
      id: true,
      name: true,
      sku: true,
      salePriceToman: true,
      campaignBasePriceToman: true,
      isActive: true,
    },
  },
} satisfies Prisma.ProductSelect;

type PriceProduct = Prisma.ProductGetPayload<{ select: typeof productPricePreviewSelect }>;

export function variantLabel({ name, sku }: { name: string | null; sku: string }) {
  return name ? `${name} · ${sku}` : sku;
}

function productTarget(product: PriceProduct) {
  return {
    productId: product.id,
    categoryIds: product.categories.map(({ categoryId }) => categoryId),
  };
}

function priceTargets(product: PriceProduct, v2: boolean) {
  const active = product.variants.filter(({ isActive }) => isActive);
  const activeVariantCount = active.length;
  const variants = [undefined, ...product.variants];
  return variants.map((variant) => ({
    ...effectiveCampaignPrice(
      product,
      variant ?? (v2 && activeVariantCount === 1 ? active[0] : undefined),
      activeVariantCount,
    ),
    variantId: variant?.id ?? null,
    label: variant ? variantLabel(variant) : 'قیمت پیش‌فرض',
    active: product.status === 'ACTIVE' && (variant?.isActive ?? true),
    activeVariantCount,
  }));
}

export function projectProductPricePreview(
  product: PriceProduct,
  campaign: Campaign,
  kind: CampaignPromotion['kind'] | undefined,
  v2: boolean,
  policy: V2PricingPolicy | null,
  candidates: CatalogPromotionCandidate[],
  inFestival = true,
): CampaignBatchPriceItemDto {
  const target = productTarget(product);
  const inScope =
    inFestival &&
    (policy ? isV2PromotionTarget(campaign, policy, target) : isPromotionTarget(campaign, target));
  return {
    productId: product.id,
    slug: product.slug,
    name: product.name,
    inScope,
    prices: priceTargets(product, v2).map(
      ({ variantId, label, active, ordinaryToman, baseToman, activeVariantCount }) => {
        const specialPrice =
          policy && kind === 'FIXED_PRICE' && inScope
            ? resolveV2SpecialPrice(policy, {
                productId: product.id,
                variantId,
                activeVariantCount,
                unitSalePriceToman: ordinaryToman,
                campaignBasePriceToman: baseToman,
              })
            : null;
        return {
          variantId,
          label,
          active,
          regularToman: ordinaryToman,
          ...(v2
            ? {
                campaignBasePriceToman: baseToman,
                ...(inScope && kind && kind !== 'FIXED_PRICE' && kind !== 'FREE_SHIPPING'
                  ? { campaignBasePriceValid: hasValidCampaignBase(ordinaryToman, baseToman) }
                  : {}),
                ...(specialPrice
                  ? {
                      specialPriceStatus: specialPrice.status,
                      specialPriceToman: specialPrice.priceToman,
                    }
                  : {}),
              }
            : {}),
          offer: selectCatalogPromotion(
            !inFestival || (v2 && !active) ? [] : candidates,
            { ...target, variantId },
            ordinaryToman,
            undefined,
            v2 && policy
              ? { campaignBasePriceToman: baseToman, activeVariantCount, policy }
              : undefined,
          ),
        };
      },
    ),
  };
}

export function proposeGroupPrices(
  campaign: Campaign,
  products: PriceProduct[],
  policy: V2PricingPolicy,
  { kind, value }: PromotionPriceAdjustmentDto,
): V2PricingPolicy['specialPrices'] {
  if (kind === 'PERCENT' && value > 5_000)
    throw new BadRequestException('The group percentage cannot exceed 50 percent.');
  const key = (productId: string, variantId: string | null) => `${productId}/${variantId ?? ''}`;
  const prices = new Map(
    policy.specialPrices.map((price) => [key(price.productId, price.variantId), price]),
  );
  let adjusted = 0;
  for (const product of products) {
    if (
      product.status !== 'ACTIVE' ||
      !product.variants.some(({ isActive }) => isActive) ||
      !isV2PromotionTarget(campaign, policy, productTarget(product))
    )
      throw new BadRequestException(
        'Choose active products in the sales scope for the group price.',
      );
    for (const row of priceTargets(product, true)) {
      if (!row.active || (row.variantId && row.activeVariantCount <= 1)) continue;
      const id = key(product.id, row.variantId);
      if (prices.get(id)?.priceToman === null) continue;
      if (
        !hasValidCampaignBase(row.ordinaryToman, row.baseToman) ||
        row.baseToman === null ||
        row.ordinaryToman === null
      )
        throw new BadRequestException(
          'Confirm the campaign base price for every group price target.',
        );
      const priceToman =
        kind === 'PERCENT' ? percentagePriceFromBase(row.baseToman, value) : row.baseToman - value;
      if (priceToman <= 0 || priceToman > row.ordinaryToman)
        throw new BadRequestException(
          'Each proposed group price must be positive and no higher than its ordinary price.',
        );
      prices.set(id, { productId: product.id, variantId: row.variantId, priceToman });
      adjusted++;
    }
  }
  if (!adjusted)
    throw new BadRequestException('Choose at least one group price target that is not excluded.');
  if (prices.size > 500)
    throw new BadRequestException('A sales offer can contain at most 500 special price targets.');
  return [...prices.values()];
}
