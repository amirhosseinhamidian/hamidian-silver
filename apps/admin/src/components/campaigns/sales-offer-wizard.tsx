import { Alert } from '@/components/ui/alert';
import { ButtonLink } from '@/components/ui/button';
import { RetryButton } from '@/components/ui/retry-button';
import type { createAdminApiClient } from '@/lib/auth/server-api';
import type { CampaignDetail } from '@/lib/campaigns/campaign-model';
import { campaignsPath } from '@/lib/campaigns/campaign-routes';
import type { FestivalActivityContext } from '@/lib/campaigns/festival-wizard';
import {
  hasSalesOfferSelection,
  salesOfferStep,
  salesOfferStepHref,
} from '@/lib/campaigns/sales-offer-wizard';
import { CampaignBudgetReview } from './campaign-budget-review';
import { CampaignDetailView } from './campaign-detail-view';
import { CampaignEditor } from './campaign-editor';
import { CampaignProductPricePreview } from './campaign-product-price-preview';
import { CampaignSalesPanel } from './campaign-sales-panel';
import { SalesCampaignPageEditor } from './sales-campaign-page-editor';
import { SalesOfferPublication } from './sales-offer-publication';
import { SalesOfferWizardNavigation } from './sales-offer-wizard-navigation';

export async function SalesOfferWizard({
  accountId,
  client,
  campaign,
  requestedStep,
  editing,
  canWrite,
  canWriteBasePrice = false,
  canReadOperations = false,
  canReadFinance = false,
  listQuery,
  festival,
}: {
  accountId: string;
  client: ReturnType<typeof createAdminApiClient>;
  campaign?: CampaignDetail;
  requestedStep?: string;
  editing?: boolean;
  canWrite: boolean;
  canWriteBasePrice?: boolean;
  canReadOperations?: boolean;
  canReadFinance?: boolean;
  listQuery?: Record<string, string>;
  festival?: FestivalActivityContext;
}) {
  const hasSelection = Boolean(campaign && hasSalesOfferSelection(campaign));
  const step =
    !campaign || editing
      ? 'basics'
      : (salesOfferStep(requestedStep) ?? (hasSelection ? 'review' : 'products'));
  const needsRule =
    campaign &&
    (step === 'review' ||
      (hasSelection &&
        (step === 'promotion' || (step === 'products' && !campaign.salesScopeMode))));
  const [promotion, publicPage] = await Promise.all([
    needsRule
      ? client
          .GET('/api/v1/promotions/{campaignId}', {
            params: { path: { campaignId: campaign.id } },
            cache: 'no-store',
          })
          .catch(() => null)
      : null,
    campaign && step === 'review'
      ? client
          .GET('/api/v1/campaigns/{id}/sales-page', {
            params: { path: { id: campaign.id } },
            cache: 'no-store',
          })
          .catch(() => null)
      : null,
  ]);
  const rule = promotion?.data?.rule;

  return (
    <>
      {campaign && <h2 className="break-words text-lg font-bold">{campaign.name}</h2>}
      <SalesOfferWizardNavigation
        accountId={accountId}
        id={campaign?.id}
        step={step}
        listQuery={listQuery}
        festivalId={festival?.id}
      />
      {step === 'basics' || step === 'products' || step === 'budget' ? (
        <CampaignEditor
          key={`${campaign?.id ?? 'new'}-${step}-${campaign?.revision ?? 0}`}
          campaign={campaign}
          createKind="SALES"
          salesStep={step}
          view={step === 'budget' ? 'promotion' : step}
          existingSalesScopeMode={rule?.v2Policy?.scopeMode}
          canWrite={canWrite}
          listQuery={listQuery}
          festivalSales={festival}
        />
      ) : campaign && (step === 'promotion' || step === 'quota') ? (
        hasSelection ? (
          <CampaignSalesPanel
            canWriteBasePrice={canWriteBasePrice}
            campaign={campaign}
            rule={rule}
            section={step}
            canWrite={canWrite}
          />
        ) : (
          <Alert
            tone="warning"
            action={
              <ButtonLink
                size="sm"
                variant="outline"
                href={salesOfferStepHref(campaign.id, 'products', listQuery, festival?.id)}
              >
                انتخاب محصولات
              </ButtonLink>
            }
          >
            ابتدا محدودهٔ محصولات پیشنهاد را ذخیره کنید.
          </Alert>
        )
      ) : campaign ? (
        <>
          <SalesOfferPublication
            key={campaign.revision}
            campaign={campaign}
            rule={rule}
            canWrite={canWrite}
            listQuery={listQuery}
            festivalId={festival?.id}
          />
          {publicPage?.data ? (
            <SalesCampaignPageEditor
              key={`sales-page-${publicPage.data.revision}`}
              campaign={campaign}
              editor={publicPage.data}
              canWrite={canWrite}
            />
          ) : (
            <Alert tone="danger" action={<RetryButton />}>
              دریافت تنظیمات صفحهٔ عمومی ممکن نشد.
            </Alert>
          )}
          <div className="flex flex-wrap gap-2">
            {canReadOperations && (
              <ButtonLink
                variant="outline"
                size="sm"
                href={campaignsPath('sales', { ...listQuery, id: campaign.id, step: 'operations' })}
              >
                مرکز عملیات
              </ButtonLink>
            )}
            {canWrite && (
              <ButtonLink
                variant="outline"
                size="sm"
                href={campaignsPath('sales', { ...listQuery, id: campaign.id, step: 'links' })}
              >
                لینک ردیابی
              </ButtonLink>
            )}
            {canReadFinance && (
              <ButtonLink
                variant="outline"
                size="sm"
                href={`/growth/campaigns/${encodeURIComponent(campaign.trackingId)}`}
              >
                گزارش عملکرد کمپین
              </ButtonLink>
            )}
          </div>
          <CampaignBudgetReview
            key={`budget-${campaign.revision}`}
            campaign={campaign}
            rule={rule ?? null}
          />
          {!promotion?.data && (
            <Alert tone="danger" action={<RetryButton />}>
              دریافت قانون تخفیف ممکن نشد.
            </Alert>
          )}
          {rule && (
            <CampaignProductPricePreview
              canWriteBasePrice={canWriteBasePrice}
              campaignId={campaign.id}
            />
          )}
          <CampaignDetailView
            key={`${campaign.id}-${campaign.revision}`}
            campaign={campaign}
            canWrite={canWrite}
            listQuery={listQuery}
            detailPath={salesOfferStepHref(campaign.id, 'review', listQuery, festival?.id)}
            showPublicationActions={false}
          />
        </>
      ) : null}
    </>
  );
}
