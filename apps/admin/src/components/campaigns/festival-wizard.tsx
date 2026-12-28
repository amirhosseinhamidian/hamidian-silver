import type { ReactNode } from 'react';
import { CampaignLinkBuilder } from '@/components/site-settings/campaign-link-builder';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { ButtonLink } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { RetryButton } from '@/components/ui/retry-button';
import type { createAdminApiClient } from '@/lib/auth/server-api';
import {
  campaignStatusLabels,
  isCampaignId,
  type CampaignDetail,
} from '@/lib/campaigns/campaign-model';
import { campaignsPath, festivalManagementPath } from '@/lib/campaigns/campaign-routes';
import { festivalSteps, type FestivalStep } from '@/lib/campaigns/festival-wizard';
import { formatAdminDateTime } from '@/lib/presentation/formatters';
import { CampaignBudgetReview } from './campaign-budget-review';
import { CampaignDetailView } from './campaign-detail-view';
import { CampaignEditor } from './campaign-editor';
import { CampaignLandingEditor } from './campaign-landing-editor';
import { CampaignSalesPanel } from './campaign-sales-panel';
import { FestivalDraftGuard } from './festival-draft-guard';
import { FestivalPublicationReview } from './festival-publication-review';
import { FestivalPublicationRestore } from './festival-publication-restore';
import { FestivalWizardNavigation } from './festival-wizard-navigation';
import { FestivalWorkspace } from './festival-workspace';
import { FestivalRelatedActivities } from './festival-related-activities';
import { FestivalProductsPanel } from './festival-products-panel';
import { MarketingCampaignEditor } from './marketing-campaign-editor';
import { SalesOfferWizard } from './sales-offer-wizard';

type FestivalPanel = FestivalStep | 'links' | 'operations' | 'overview' | 'orders';

export async function FestivalWizard({
  campaign,
  client,
  accountId,
  listQuery,
  step,
  canWrite,
  canWriteBasePrice = false,
  canReadOperations,
  canReadFinance,
  activity,
  offerStep,
  management = false,
  operations,
  activityHistoryPage,
}: {
  campaign: CampaignDetail;
  client: ReturnType<typeof createAdminApiClient>;
  accountId: string;
  listQuery?: Record<string, string>;
  step: FestivalPanel;
  canWrite: boolean;
  canWriteBasePrice?: boolean;
  canReadOperations: boolean;
  canReadFinance: boolean;
  activity?: string;
  offerStep?: string;
  management?: boolean;
  operations?: ReactNode;
  activityHistoryPage?: number;
}) {
  const { id, name, revision } = campaign;
  const canEdit = canWrite && campaign.status === 'DRAFT';
  const festivalV2 = campaign.activityVersion === 2;
  const festivalContext = {
    id,
    name,
    startsTehran: campaign.startsTehran,
    endsTehran: campaign.endsTehran,
  };
  const params = { path: { id } };
  const designStep =
    step === 'theme' || step === 'placements' || step === 'landing' || step === 'review';
  const href = (target: FestivalPanel) =>
    management
      ? festivalManagementPath(id, { ...listQuery, step: target })
      : campaignsPath('festivals', { ...listQuery, id, step: target });
  const next = festivalSteps[festivalSteps.findIndex(({ id }) => id === step) + 1];
  const continueHref = canEdit && next ? href(next.id) : undefined;
  const [promotion, landing, festival, related] = await Promise.all([
    !festivalV2 && (step === 'promotion' || step === 'review')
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
    (step === 'marketing' && !festivalV2)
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
      festivalPage={view === 'basics' || view === 'placements' ? landingEditor?.landing : undefined}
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
    case 'overview':
      panel = (
        <>
          {!canReadOperations && (
            <Card
              title={name}
              action={
                <Badge>
                  {campaign.archivedAt ? 'بایگانی‌شده' : campaignStatusLabels[campaign.status]}
                </Badge>
              }
            >
              <p className="text-sm">
                شروع {formatAdminDateTime(campaign.startsAt)} · پایان{' '}
                {formatAdminDateTime(campaign.endsAt)}
              </p>
            </Card>
          )}
          {operations}
          {festivalV2 && (
            <FestivalRelatedActivities
              id={id}
              role="SALES"
              editable={false}
              listQuery={listQuery}
              management
            />
          )}
        </>
      );
      break;
    case 'orders':
    case 'operations':
      panel = operations;
      break;
    case 'basics':
      panel = landingEditor ? campaignEditor('basics') : landingError;
      break;
    case 'products':
      panel = (
        <>
          {management && (
            <FestivalProductsPanel key={id} campaignId={id} quotaHref={href('promotion')} />
          )}
          {!festivalV2 && campaignEditor('products')}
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
    case 'promotion': {
      if (festivalV2) {
        const selected =
          (canWrite || management) && activity && isCampaignId(activity)
            ? await client
                .GET('/api/v1/campaigns/{id}', {
                  params: { path: { id: activity }, query: { page: activityHistoryPage } },
                  cache: 'no-store',
                })
                .catch(() => null)
            : null;
        const offer = selected?.data;
        const linkedOffer =
          offer?.salesFestivalId === id &&
          offer.managementPurpose === 'SALES' &&
          offer.activityVersion === 2
            ? offer
            : null;
        const ended = campaign.status === 'ENDED' || Boolean(campaign.archivedAt);
        const editingOffer = Boolean(linkedOffer?.status === 'DRAFT' && !ended);
        if (management && linkedOffer && !(canWrite && editingOffer)) {
          const offerPath = (section: string) =>
            festivalManagementPath(id, {
              ...listQuery,
              step: 'promotion',
              activity: linkedOffer.id,
              offerStep: section,
            });
          const quota = offerStep === 'quota';
          const offerCanWrite = canWrite && (!ended || linkedOffer.status === 'ENDED');
          const salesRule = quota
            ? null
            : await client
                .GET('/api/v1/promotions/{campaignId}', {
                  params: { path: { campaignId: linkedOffer.id } },
                  cache: 'no-store',
                })
                .catch(() => null);
          panel = (
            <>
              <nav className="flex flex-wrap gap-2" aria-label="مدیریت پیشنهاد متصل">
                <ButtonLink href={href('promotion')} variant="outline" size="sm">
                  بازگشت به پیشنهادهای جشنواره
                </ButtonLink>
                <ButtonLink
                  href={offerPath('review')}
                  variant={quota ? 'outline' : 'secondary'}
                  aria-current={!quota ? 'page' : undefined}
                  size="sm"
                >
                  وضعیت و سابقهٔ پیشنهاد
                </ButtonLink>
                <ButtonLink
                  href={offerPath('quota')}
                  variant={quota ? 'secondary' : 'outline'}
                  aria-current={quota ? 'page' : undefined}
                  size="sm"
                >
                  سهمیه و پیش‌نمایش قیمت
                </ButtonLink>
              </nav>
              {quota ? (
                <CampaignSalesPanel
                  canWriteBasePrice={canWriteBasePrice}
                  key={linkedOffer.id}
                  campaign={linkedOffer}
                  rule={null}
                  canWrite={offerCanWrite && !linkedOffer.archivedAt}
                  section="quota"
                  liveQuotaBatch
                />
              ) : (
                <>
                  <CampaignDetailView
                    key={`${linkedOffer.id}-${linkedOffer.revision}`}
                    campaign={linkedOffer}
                    canWrite={offerCanWrite}
                    listQuery={listQuery}
                    detailPath={offerPath('review')}
                  />
                  <CampaignSalesPanel
                    canWriteBasePrice={canWriteBasePrice}
                    campaign={linkedOffer}
                    rule={salesRule?.data?.rule}
                    rateTargets={salesRule?.data?.rateTargets}
                    canWrite={false}
                    section="promotion"
                  />
                </>
              )}
            </>
          );
          break;
        }
        panel =
          canWrite && (editingOffer || (canEdit && activity === 'new')) ? (
            <>
              <ButtonLink href={href('promotion')} variant="outline">
                بازگشت به پیشنهادهای جشنواره
              </ButtonLink>
              <SalesOfferWizard
                canWriteBasePrice={canWriteBasePrice}
                accountId={accountId}
                client={client}
                campaign={editingOffer ? (linkedOffer ?? undefined) : undefined}
                requestedStep={offerStep}
                canWrite={canWrite}
                listQuery={listQuery}
                festival={festivalContext}
              />
            </>
          ) : (
            <>
              {management && activity && (
                <Alert tone="info">
                  این پیشنهاد در فهرست پیشنهادهای متصل به جشنواره در دسترس نیست.
                </Alert>
              )}
              <FestivalRelatedActivities
                id={id}
                role="SALES"
                editable={canEdit}
                listQuery={listQuery}
                management={management}
              />
            </>
          );
        break;
      }
      panel = (
        <>
          {campaignEditor('promotion')}
          <CampaignSalesPanel
            canWriteBasePrice={canWriteBasePrice}
            campaign={campaign}
            rule={rule}
            rateTargets={promotion?.data?.rateTargets}
            canWrite={canWrite}
            promotionContinueHref={continueHref}
          />
        </>
      );
      break;
    }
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
              savedLanding &&
              ((live && savedLanding.seoMode === 'RECURRING') || landingEditor?.prelaunchPublic)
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
      if (festivalV2) {
        panel =
          canEdit && activity === 'new' ? (
            <MarketingCampaignEditor festivalContext={festivalContext} listQuery={listQuery} />
          ) : (
            <>
              <FestivalRelatedActivities
                id={id}
                role="MARKETING"
                editable={canEdit}
                listQuery={listQuery}
                management={management}
              />
              {canWrite && builder}
            </>
          );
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
          <FestivalPublicationReview
            key={`publication-${id}-${revision}`}
            campaign={campaign}
            canWrite={canWrite}
            listQuery={listQuery}
          />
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
                  key={`${id}-preview-${design.revision}`}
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
          {festivalV2 ? (
            <FestivalRelatedActivities
              id={id}
              role="SALES"
              editable={false}
              listQuery={listQuery}
              management={management}
            />
          ) : promotion?.data ? (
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
            detailPath={href('review')}
            publicationManaged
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

  if (management) {
    const tabs = [
      { id: 'overview', label: 'نمای کلی' },
      { id: 'products', label: 'محصولات' },
      { id: 'promotion', label: 'پیشنهادهای فروش' },
      { id: 'landing', label: 'طراحی و نمایش' },
      ...(canReadOperations ? [{ id: 'orders', label: 'سفارش‌ها' } as const] : []),
      { id: 'marketing', label: 'بازاریابی' },
      { id: 'review', label: 'انتشار و تاریخچه' },
      ...(canWrite ? [{ id: 'links', label: 'لینک ردیابی' } as const] : []),
    ] as const;
    return (
      <>
        <h2 className="break-words text-lg font-bold">مدیریت جشنواره · {name}</h2>
        <nav className="flex flex-wrap gap-2" aria-label="مدیریت جشنواره">
          {tabs.map(({ id: tab, label }) => (
            <ButtonLink
              key={tab}
              href={href(tab)}
              variant={
                tab === step ||
                (tab === 'landing' && (step === 'theme' || step === 'placements')) ||
                (tab === 'overview' && step === 'operations')
                  ? 'secondary'
                  : 'outline'
              }
              aria-current={
                tab === step ||
                (tab === 'landing' && (step === 'theme' || step === 'placements')) ||
                (tab === 'overview' && step === 'operations')
                  ? 'page'
                  : undefined
              }
              size="sm"
            >
              {label}
            </ButtonLink>
          ))}
          {!campaign.archivedAt && (
            <ButtonLink href={`${festivalManagementPath(id)}/seo`} variant="outline" size="sm">
              صفحهٔ عمومی و سئو
            </ButtonLink>
          )}
          {canReadFinance && (
            <ButtonLink href={`/growth/festivals/${id}`} variant="outline" size="sm">
              گزارش عملکرد
            </ButtonLink>
          )}
        </nav>
        {(step === 'landing' || step === 'theme' || step === 'placements') && (
          <nav className="flex flex-wrap gap-2" aria-label="بخش‌های طراحی جشنواره">
            {(
              [
                { id: 'landing', label: 'بخش‌های صفحه' },
                { id: 'theme', label: 'ظاهر جشنواره' },
                { id: 'placements', label: 'جایگاه‌های نمایش' },
              ] as const
            ).map(({ id: tab, label }) => (
              <ButtonLink
                key={tab}
                href={href(tab)}
                variant={tab === step ? 'secondary' : 'outline'}
                aria-current={tab === step ? 'page' : undefined}
                size="sm"
              >
                {label}
              </ButtonLink>
            ))}
          </nav>
        )}
        {panel}
      </>
    );
  }

  return (
    <FestivalDraftGuard key={`${id}-${step}-${activity ?? ''}-${offerStep ?? ''}`}>
      <FestivalWizardNavigation
        id={id}
        accountId={accountId}
        name={name}
        step={festivalSteps.find(({ id: tab }) => tab === step)?.id}
        remember={canEdit}
        listQuery={listQuery}
      />
      {(canReadOperations || canReadFinance || canWrite) && (
        <div className="flex flex-wrap gap-2">
          {canWrite && !canEdit && (
            <ButtonLink
              href={href('links')}
              variant={step === 'links' ? 'secondary' : 'outline'}
              aria-current={step === 'links' ? 'page' : undefined}
              size="sm"
            >
              لینک ردیابی
            </ButtonLink>
          )}
          {canReadOperations && (
            <ButtonLink href={href('operations')} variant="outline" size="sm">
              مرکز عملیات
            </ButtonLink>
          )}
          {!campaign.archivedAt && (
            <ButtonLink href={`${festivalManagementPath(id)}/seo`} variant="outline" size="sm">
              صفحهٔ عمومی و سئو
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
