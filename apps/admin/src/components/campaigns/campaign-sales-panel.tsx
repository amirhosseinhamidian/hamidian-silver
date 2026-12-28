import type { components } from '@hamidian/contracts';

import { Alert } from '@/components/ui/alert';
import { RetryButton } from '@/components/ui/retry-button';
import type { CampaignDetail } from '@/lib/campaigns/campaign-model';
import { CampaignProductPricePreview } from './campaign-product-price-preview';
import { CampaignPromotionEditor } from './campaign-promotion-editor';
import { CampaignQuotaBatchEditor } from './campaign-quota-batch-editor';
import { CampaignQuotaEditor } from './campaign-quota-editor';

export function CampaignSalesPanel({
  campaign,
  rule,
  rateTargets,
  canWrite,
  canWriteBasePrice = false,
  section = 'all',
  promotionContinueHref,
  liveQuotaBatch = false,
}: {
  campaign: CampaignDetail;
  rule: components['schemas']['SavePromotionDto'] | null | undefined;
  rateTargets?: components['schemas']['PromotionRateTargetDto'][];
  canWrite: boolean;
  canWriteBasePrice?: boolean;
  section?: 'all' | 'promotion' | 'quota';
  promotionContinueHref?: string;
  liveQuotaBatch?: boolean;
}) {
  if (rule === undefined && section !== 'quota') {
    return (
      <Alert tone="danger" action={<RetryButton />}>
        دریافت قانون تخفیف ممکن نشد.
      </Alert>
    );
  }
  const v2Sales = campaign.activityVersion === 2 && campaign.managementPurpose === 'SALES';
  const canAddQuota = ['DRAFT', 'APPROVED', 'SCHEDULED'].includes(campaign.status);
  const canBatchExisting = liveQuotaBatch && ['ACTIVE', 'PAUSED'].includes(campaign.status);

  return (
    <>
      {section !== 'quota' && (
        <CampaignPromotionEditor
          canWriteBasePrice={canWriteBasePrice}
          key={`promotion-${campaign.id}-${promotionContinueHref ? '' : campaign.revision}-${rule?.expectedVersion ?? 0}`}
          id={campaign.id}
          rule={rule ?? null}
          rateTargets={rateTargets}
          allowPercentageOverrides={campaign.kind === 'FESTIVAL'}
          allowFixedPrice={v2Sales}
          savedScopeMode={campaign.salesScopeMode ?? undefined}
          editable={canWrite && campaign.status === 'DRAFT'}
          continueHref={promotionContinueHref}
        />
      )}
      {section !== 'promotion' && (
        <CampaignQuotaEditor
          key={`quota-${campaign.id}`}
          campaignId={campaign.id}
          canWrite={canWrite}
          canAdd={canAddQuota}
        />
      )}
      {section !== 'promotion' && canWrite && (canAddQuota || canBatchExisting) && v2Sales && (
        <CampaignQuotaBatchEditor campaignId={campaign.id} existingOnly={canBatchExisting} />
      )}
      {section !== 'promotion' && (
        <CampaignProductPricePreview
          canWriteBasePrice={canWriteBasePrice}
          key={`prices-${campaign.id}-${campaign.revision}`}
          campaignId={campaign.id}
        />
      )}
    </>
  );
}
