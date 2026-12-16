import type { components } from '@hamidian/contracts';

import { Alert } from '@/components/ui/alert';
import { RetryButton } from '@/components/ui/retry-button';
import type { CampaignDetail } from '@/lib/campaigns/campaign-model';
import { CampaignProductPricePreview } from './campaign-product-price-preview';
import { CampaignPromotionEditor } from './campaign-promotion-editor';
import { CampaignQuotaEditor } from './campaign-quota-editor';

export function CampaignSalesPanel({
  campaign,
  rule,
  rateTargets,
  canWrite,
  section = 'all',
}: {
  campaign: CampaignDetail;
  rule: components['schemas']['SavePromotionDto'] | null | undefined;
  rateTargets?: components['schemas']['PromotionRateTargetDto'][];
  canWrite: boolean;
  section?: 'all' | 'promotion' | 'quota';
}) {
  if (rule === undefined && section !== 'quota') {
    return (
      <Alert tone="danger" action={<RetryButton />}>
        دریافت قانون تخفیف ممکن نشد.
      </Alert>
    );
  }

  return (
    <>
      {section !== 'quota' && (
        <CampaignPromotionEditor
          key={`promotion-${campaign.id}-${campaign.revision}-${rule?.expectedVersion ?? 0}`}
          id={campaign.id}
          rule={rule ?? null}
          rateTargets={rateTargets}
          allowPercentageOverrides={campaign.kind === 'FESTIVAL'}
          allowFixedPrice={campaign.activityVersion === 2 && campaign.managementPurpose === 'SALES'}
          savedScopeMode={campaign.salesScopeMode ?? undefined}
          editable={canWrite && campaign.status === 'DRAFT'}
        />
      )}
      {section !== 'promotion' && (
        <CampaignQuotaEditor
          key={`quota-${campaign.id}`}
          campaignId={campaign.id}
          canWrite={canWrite}
          canAdd={['DRAFT', 'APPROVED', 'SCHEDULED'].includes(campaign.status)}
        />
      )}
      {section !== 'promotion' && (
        <CampaignProductPricePreview
          key={`prices-${campaign.id}-${campaign.revision}`}
          campaignId={campaign.id}
        />
      )}
    </>
  );
}
