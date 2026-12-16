import { CampaignLinkBuilder } from '@/components/site-settings/campaign-link-builder';
import { Alert } from '@/components/ui/alert';
import { ButtonLink } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { RetryButton } from '@/components/ui/retry-button';
import type { createAdminApiClient } from '@/lib/auth/server-api';
import { campaignStatusLabels, type CampaignDetail } from '@/lib/campaigns/campaign-model';
import { campaignsPath } from '@/lib/campaigns/campaign-routes';
import {
  festivalStepHref,
  festivalSteps,
  type FestivalStep,
} from '@/lib/campaigns/festival-wizard';
import { CampaignBudgetReview } from './campaign-budget-review';
import { CampaignDetailView } from './campaign-detail-view';
import { CampaignEditor } from './campaign-editor';
import { CampaignLandingEditor } from './campaign-landing-editor';
import { CampaignSalesPanel } from './campaign-sales-panel';
import { FestivalDraftGuard } from './festival-draft-guard';
import { FestivalPublicationRestore } from './festival-publication-restore';
import { FestivalWizardNavigation } from './festival-wizard-navigation';
import { FestivalWorkspace } from './festival-workspace';

export async function FestivalWizard({
  campaign,
  client,
  accountId,
  listQuery,
  step,
  canWrite,
  canReadOperations,
  canReadFinance,
}: {
  campaign: CampaignDetail;
  client: ReturnType<typeof createAdminApiClient>;
  accountId: string;
  listQuery?: Record<string, string>;
  step: FestivalStep | 'links';
  canWrite: boolean;
  canReadOperations: boolean;
  canReadFinance: boolean;
}) {
  const { id, name, revision } = campaign;
  const canEdit = canWrite && campaign.status === 'DRAFT';
  const params = { path: { id } };
  const designStep =
    step === 'theme' || step === 'placements' || step === 'landing' || step === 'review';
  const href = (target: FestivalStep) => festivalStepHref(id, target, listQuery);
  const next = festivalSteps[festivalSteps.findIndex(({ id }) => id === step) + 1];
  const continueHref = canEdit && next ? href(next.id) : undefined;
  const [promotion, landing, festival, related] = await Promise.all([
    step === 'promotion' || step === 'review'
      ? client
          .GET('/api/v1/promotions/{campaignId}', {
            params: { path: { campaignId: id } },
            cache: 'no-store',
          })
          .catch(() => null)
      : null,
    designStep ||
    step === 'products' ||
    step === 'basics' ||
    step === 'links' ||
    step === 'marketing'
      ? client
          .GET('/api/v1/campaigns/{id}/landing', { params, cache: 'no-store' })
          .catch(() => null)
      : null,
    designStep
      ? client.GET('/api/v1/campaigns/{id}/design', { params, cache: 'no-store' }).catch(() => null)
      : null,
    step === 'marketing'
      ? client
          .GET('/api/v1/campaigns/{id}/relationships', { params, cache: 'no-store' })
          .catch(() => null)
      : null,
  ]);
  const landingEditor = landing?.data;
  const design = festival?.data;
  const rule = promotion?.data?.rule;
  const budget = (
    <CampaignBudgetReview
      key={`budget-${id}-${revision}`}
      campaign={campaign}
      rule={rule ?? null}
    />
  );
  const campaignEditor = (view: 'basics' | 'products' | 'promotion' | 'placements') => (
    <CampaignEditor
      key={`${id}-${view}`}
      campaign={campaign}
      view={view}
      canWrite={canEdit}
      festivalWizard
      listQuery={listQuery}
      festivalPage={view === 'basics' ? landingEditor?.landing : undefined}
    />
  );
  const landingError = (
    <Alert tone="danger" action={<RetryButton />}>
      دریافت تنظیمات لندینگ ممکن نشد.
    </Alert>
  );
  const noLanding = (
    <Alert
      tone="info"
      action={
        <ButtonLink href={href('basics')} size="sm" variant="outline">
          اطلاعات و زمان‌بندی
        </ButtonLink>
      }
    >
      {canEdit
        ? 'ابتدا عنوان و نشانی عمومی را در مرحلهٔ اطلاعات و زمان‌بندی ذخیره کنید.'
        : 'برای این جشنواره هنوز صفحه و مجموعه‌ای ذخیره نشده است.'}
    </Alert>
  );

  let panel;
  switch (step) {
    case 'basics':
      panel = landingEditor ? campaignEditor('basics') : landingError;
      break;
    case 'products':
      panel = (
        <>
          {campaignEditor('products')}
          {landingEditor?.landing ? (
            <CampaignLandingEditor
              key={`collection-${id}`}
              campaign={campaign}
              editor={landingEditor}
              canWrite={canWrite}
              view="collection"
              continueHref={continueHref}
            />
          ) : landingEditor ? (
            noLanding
          ) : (
            landingError
          )}
        </>
      );
      break;
    case 'promotion':
      panel = (
        <>
          {campaignEditor('promotion')}
          <CampaignSalesPanel
            campaign={campaign}
            rule={rule}
            rateTargets={promotion?.data?.rateTargets}
            canWrite={canWrite}
            promotionContinueHref={continueHref}
          />
        </>
      );
      break;
    case 'links':
    case 'marketing': {
      const savedLanding = landingEditor?.landing;
      const live = campaign.status === 'ACTIVE' && !campaign.archivedAt;
      const builder = (
        <CampaignLinkBuilder
          campaignName={name}
          campaignStatus={campaignStatusLabels[campaign.status]}
          canReadReports={canReadFinance}
          campaign={{
            destination:
              live && savedLanding?.seoMode === 'RECURRING'
                ? `/campaigns/${savedLanding.slug}`
                : '/products',
            campaignId: campaign.trackingId,
            campaign: campaign.trackingLabel,
            medium: '',
          }}
        />
      );
      if (step === 'links') {
        panel = builder;
        break;
      }
      const linkedMarketing = related?.data?.items.filter(
        (activity) => activity.kind === 'MARKETING',
      );
      panel = (
        <>
          <Card
            title="بازاریابی اختیاری"
            description="برای انتشار جشنواره می‌توانید از این مرحله عبور کنید."
          >
            {linkedMarketing?.length ? (
              <ul className="space-y-2">
                {linkedMarketing.map((activity) => (
                  <li key={activity.id}>
                    <ButtonLink
                      href={campaignsPath('marketing', { id: activity.id })}
                      variant="outline"
                      size="sm"
                    >
                      {activity.name}
                    </ButtonLink>
                  </li>
                ))}
              </ul>
            ) : linkedMarketing ? (
              <p className="text-sm">کمپین بازاریابی مرتبطی در این صفحه وجود ندارد.</p>
            ) : (
              <Alert tone="danger" action={<RetryButton />}>
                فهرست فعالیت‌های مرتبط دریافت نشد.
              </Alert>
            )}
            <ButtonLink
              href={campaignsPath('marketing')}
              className="mt-3"
              variant="outline"
              size="sm"
            >
              مدیریت کمپین‌های بازاریابی
            </ButtonLink>
          </Card>
          {canWrite && builder}
        </>
      );
      break;
    }
    case 'review':
      panel = (
        <>
          {landingEditor && Boolean(landingEditor.publishedVersions?.length) && (
            <FestivalPublicationRestore
              campaignId={id}
              revision={landingEditor.revision}
              versions={landingEditor.publishedVersions ?? []}
              editable={canEdit}
            />
          )}
          {!landingEditor && landingError}
          {landingEditor && !landingEditor.landing && noLanding}
          {landingEditor?.landing && (
            <>
              <CampaignLandingEditor
                campaign={campaign}
                editor={landingEditor}
                canWrite={false}
                view="collection"
              />
              {design ? (
                <FestivalWorkspace
                  campaign={campaign}
                  landing={landingEditor}
                  festival={design}
                  canWrite={false}
                  view="preview"
                />
              ) : (
                <Alert tone="danger" action={<RetryButton />}>
                  دریافت طرح جشنواره ممکن نشد.
                </Alert>
              )}
            </>
          )}
          {promotion?.data ? (
            budget
          ) : (
            <Alert tone="danger" action={<RetryButton />}>
              دریافت قانون تخفیف ممکن نشد.
            </Alert>
          )}
          <CampaignDetailView
            key={`${id}-${revision}`}
            campaign={campaign}
            canWrite={canWrite}
            listQuery={listQuery}
            detailPath={festivalStepHref(id, 'review', listQuery)}
          />
        </>
      );
      break;
    default: {
      const view = step === 'landing' ? 'sections' : step;
      panel = (
        <>
          {step === 'placements' && campaignEditor('placements')}
          {!landingEditor ? (
            landingError
          ) : !landingEditor.landing ? (
            noLanding
          ) : design ? (
            <FestivalWorkspace
              key={view === 'placements' ? `${id}-${view}` : `${id}-${view}-${design.revision}`}
              campaign={campaign}
              landing={landingEditor}
              festival={design}
              canWrite={canWrite}
              view={view}
              continueHref={continueHref}
            />
          ) : (
            <>
              <Alert tone="danger" action={<RetryButton />}>
                دریافت طرح جشنواره ممکن نشد.
              </Alert>
              {step === 'placements' && (
                <CampaignLandingEditor
                  campaign={campaign}
                  editor={landingEditor}
                  canWrite={canWrite}
                  view="placements"
                  continueHref={continueHref}
                />
              )}
            </>
          )}
        </>
      );
    }
  }

  return (
    <FestivalDraftGuard key={`${id}-${step}`}>
      <FestivalWizardNavigation
        id={id}
        accountId={accountId}
        name={name}
        step={step === 'links' ? undefined : step}
        remember={canEdit}
        listQuery={listQuery}
      />
      {(canReadOperations || canReadFinance || canWrite) && (
        <div className="flex flex-wrap gap-2">
          {canWrite && !canEdit && (
            <ButtonLink
              href={campaignsPath('festivals', { ...listQuery, id, step: 'links' })}
              variant={step === 'links' ? 'secondary' : 'outline'}
              aria-current={step === 'links' ? 'page' : undefined}
              size="sm"
            >
              لینک ردیابی
            </ButtonLink>
          )}
          {canReadOperations && (
            <ButtonLink
              href={campaignsPath('festivals', { ...listQuery, id, step: 'operations' })}
              variant="outline"
              size="sm"
            >
              مرکز عملیات
            </ButtonLink>
          )}
          {canReadFinance && (
            <ButtonLink href={`/growth/festivals/${id}`} variant="outline" size="sm">
              گزارش عملکرد
            </ButtonLink>
          )}
        </div>
      )}
      {panel}
    </FestivalDraftGuard>
  );
}
