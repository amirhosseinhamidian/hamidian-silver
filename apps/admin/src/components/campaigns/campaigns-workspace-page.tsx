import type { paths } from '@hamidian/contracts';
import { cookies } from 'next/headers';
import { notFound, redirect } from 'next/navigation';

import { CampaignOperationsCenter } from '@/components/campaigns/campaign-operations-center';
import { CampaignDetailView } from '@/components/campaigns/campaign-detail-view';
import { CampaignBudgetReview } from '@/components/campaigns/campaign-budget-review';
import { FestivalWorkspace } from '@/components/campaigns/festival-workspace';
import { CampaignLandingEditor } from '@/components/campaigns/campaign-landing-editor';
import { CampaignEditor } from '@/components/campaigns/campaign-editor';
import { MarketingCampaignEditor } from '@/components/campaigns/marketing-campaign-editor';
import { CampaignDraftDiscard } from '@/components/campaigns/marketing-draft-discard';
import { CampaignSalesPanel } from '@/components/campaigns/campaign-sales-panel';
import { SalesOfferWizard } from '@/components/campaigns/sales-offer-wizard';
import { SalesCampaignPageEditor } from '@/components/campaigns/sales-campaign-page-editor';
import { CampaignListFilters } from '@/components/campaigns/campaign-list-filters';
import { CampaignManagementList } from '@/components/campaigns/campaign-management-list';
import { RetryButton } from '@/components/ui/retry-button';
import { FestivalWizard } from '@/components/campaigns/festival-wizard';
import { FestivalDraftGuard } from '@/components/campaigns/festival-draft-guard';
import { FestivalWizardNavigation } from '@/components/campaigns/festival-wizard-navigation';
import { CampaignLinkBuilder } from '@/components/site-settings/campaign-link-builder';
import { Alert } from '@/components/ui/alert';
import { ButtonLink } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { requireAdminSession } from '@/lib/auth/session';
import { createAdminApiClient } from '@/lib/auth/server-api';
import { SESSION_COOKIE_NAME } from '@/lib/auth/session-cookie';
import {
  campaignOperationsOrderLabels,
  campaignStatusLabels,
  isCampaignId,
  type CampaignDetail,
} from '@/lib/campaigns/campaign-model';
import { festivalStep } from '@/lib/campaigns/festival-wizard';
import {
  campaignDetailView,
  campaignListPath,
  campaignListView,
  campaignsPath,
  salesCampaignManagementPath,
  festivalThemesPath,
  festivalManagementPath,
  type CampaignListView,
} from '@/lib/campaigns/campaign-routes';
import { loadCampaignPerformance } from '@/lib/growth/growth-data';
import { parseGrowthFilters } from '@/lib/growth/growth-report';
import { readCalendarValue } from '@/lib/presentation/dual-calendar';
import { formatAdminToman } from '@/lib/presentation/formatters';

export type CampaignWorkspacePageProps = {
  searchParams: Promise<{
    page?: string;
    view?: string;
    q?: string;
    status?: string;
    fromTehran?: string;
    toTehran?: string;
    sort?: string;
    salesKind?: string;
    id?: string;
    history?: string;
    create?: string;
    edit?: string;
    copy?: string;
    step?: string;
    activity?: string;
    offerStep?: string;
    orderPage?: string;
    quotaPage?: string;
    orderState?: string;
    orderSort?: string;
  }>;
};

type CampaignListQuery = NonNullable<paths['/api/v1/campaigns']['get']['parameters']['query']>;

const listViews: Record<CampaignListView, { title: string; description: string }> = {
  festivals: {
    title: 'جشنواره‌های فروش',
    description: 'زمان‌بندی، طراحی و انتشار جشنواره‌های فروشگاه.',
  },
  sales: {
    title: 'کمپین‌ها و پیشنهادهای فروش',
    description: 'پیشنهادهای فروش و کمپین‌های دارای قانون تخفیف، سهمیه یا سابقهٔ قیمت‌گذاری سفارش.',
  },
  marketing: {
    title: 'کمپین‌های بازاریابی',
    description: 'فعالیت‌های بازاریابی و کمپین‌های دارای هزینهٔ کانال تبلیغاتی.',
  },
};

const campaignCreateActions = [
  { section: 'festivals', create: '1', label: 'جشنوارهٔ جدید' },
  { section: 'sales', create: 'sales', label: 'پیشنهاد فروش جدید' },
  { section: 'marketing', create: 'marketing', label: 'کمپین بازاریابی جدید' },
] as const;

function campaignsHref(view?: CampaignListView, page = 1, params?: Record<string, string>) {
  return campaignsPath(view, { ...params, ...(page > 1 ? { page: String(page) } : {}) });
}

function pageNumber(value?: string) {
  const page = Number(value);
  return Number.isSafeInteger(page) && page >= 1 && page <= 10_000 ? page : 1;
}

function campaignFilters(
  params: Awaited<CampaignWorkspacePageProps['searchParams']>,
  section?: CampaignListView,
): Pick<CampaignListQuery, 'q' | 'status' | 'fromTehran' | 'toTehran' | 'sort' | 'salesKind'> {
  const q = typeof params.q === 'string' ? params.q.trim().slice(0, 150) : '';
  const status =
    typeof params.status === 'string' && Object.hasOwn(campaignStatusLabels, params.status)
      ? (params.status as keyof typeof campaignStatusLabels)
      : undefined;
  const fromTehran =
    typeof params.fromTehran === 'string' && readCalendarValue(params.fromTehran, 'date-time')
      ? params.fromTehran
      : undefined;
  const toTehran =
    typeof params.toTehran === 'string' && readCalendarValue(params.toTehran, 'date-time')
      ? params.toTehran
      : undefined;
  return {
    ...(q ? { q } : {}),
    ...(status ? { status } : {}),
    ...(fromTehran ? { fromTehran } : {}),
    ...(toTehran ? { toTehran } : {}),
    ...(params.sort === 'oldest' ? { sort: 'oldest' as const } : {}),
    ...(section === 'sales' && (params.salesKind === 'offers' || params.salesKind === 'existing')
      ? { salesKind: params.salesKind }
      : {}),
  };
}

export async function CampaignsWorkspacePage({
  searchParams,
  section,
  salesManagementId,
  festivalManagementId,
}: CampaignWorkspacePageProps & {
  section?: CampaignListView;
  salesManagementId?: string;
  festivalManagementId?: string;
}) {
  const query = await searchParams;
  const managementId = salesManagementId ?? festivalManagementId;
  const params = managementId ? { ...query, id: managementId, create: undefined } : query;
  const legacyView = campaignListView(params.view);
  const user = await requireAdminSession({
    permissions: ['settings.read'],
    returnTo: festivalManagementId
      ? festivalManagementPath(festivalManagementId, query)
      : salesManagementId
        ? salesCampaignManagementPath(salesManagementId, query)
        : campaignsPath(section ?? legacyView, params),
  });
  if (!section && legacyView) redirect(campaignsPath(legacyView, params));
  if (managementId && !isCampaignId(managementId)) notFound();
  const token = (await cookies()).get(SESSION_COOKIE_NAME)?.value;
  const {
    id,
    create,
    page,
    history,
    edit,
    copy,
    step,
    orderPage,
    quotaPage,
    orderState,
    orderSort,
  } = params;
  const listView = section;
  const listPage = pageNumber(page);
  const filters = campaignFilters(params, listView);
  const listQuery = {
    ...filters,
    ...(listPage > 1 ? { page: String(listPage) } : {}),
  };
  const canReadOperations = user.permissions.includes('orders.read');
  const operationsPage = (value?: string) => Math.min(pageNumber(value), 1000);
  const orderFilter =
    typeof orderState === 'string' && Object.hasOwn(campaignOperationsOrderLabels, orderState)
      ? (orderState as keyof typeof campaignOperationsOrderLabels)
      : undefined;
  const sort = orderSort === 'oldest' ? 'oldest' : 'newest';
  const canWrite = user.permissions.includes('settings.write');
  const canWriteBasePrice = user.permissions.includes('pricing.write');
  const canReadFinance = user.permissions.includes('finance.read');
  const canWriteCosts = canReadFinance && user.permissions.includes('finance.write');
  const client = createAdminApiClient(token);
  const createKinds = { '1': 'festivals', marketing: 'marketing', sales: 'sales' } as const;
  const createKind =
    typeof create === 'string' && Object.hasOwn(createKinds, create)
      ? createKinds[create as keyof typeof createKinds]
      : null;
  const showingList = id === undefined && !(createKind && canWrite);
  let returnView = listView;

  async function campaignOperations(
    campaign: CampaignDetail,
    section?: CampaignListView,
    view: 'all' | 'orders' | 'overview' = 'all',
  ) {
    const operations = canReadOperations
      ? await client
          .GET('/api/v1/campaigns/{id}/operations', {
            cache: 'no-store',
            params: {
              path: { id: campaign.id },
              query: {
                orderPage: view === 'overview' ? 1 : operationsPage(orderPage),
                quotaPage: view === 'all' ? operationsPage(quotaPage) : 1,
                orderState: view === 'overview' ? undefined : orderFilter,
                orderSort: view === 'overview' ? 'newest' : sort,
              },
            },
          })
          .catch(() => null)
      : null;
    return canReadOperations ? (
      <CampaignOperationsCenter
        campaign={campaign}
        data={operations?.data ?? null}
        section={section}
        listQuery={listQuery}
        orderState={orderFilter}
        orderSort={sort}
        canWrite={canWrite}
        canEditCatalog={user.permissions.includes('catalog.write')}
        canReadAudit={user.permissions.includes('audit.read')}
        canReadFinance={canReadFinance}
        view={view}
      />
    ) : (
      <Alert tone="danger">مشاهدهٔ مرکز عملیات به دسترسی خواندن سفارش‌ها نیاز دارد.</Alert>
    );
  }

  let content;
  if (createKind && canWrite) {
    if (!section) redirect(campaignsPath(createKind, params));
    content =
      createKind === 'festivals' ? (
        <FestivalDraftGuard>
          <FestivalWizardNavigation
            accountId={user.id}
            name="جشنوارهٔ جدید"
            step="basics"
            listQuery={listQuery}
          />
          <CampaignEditor
            key={createKind}
            createKind="FESTIVAL"
            view="basics"
            listQuery={listQuery}
            festivalWizard
          />
        </FestivalDraftGuard>
      ) : createKind === 'marketing' ? (
        <MarketingCampaignEditor listQuery={listQuery} />
      ) : (
        <SalesOfferWizard
          canWriteBasePrice={canWriteBasePrice}
          accountId={user.id}
          client={client}
          canWrite={canWrite}
          listQuery={listQuery}
        />
      );
  } else if (id !== undefined) {
    const result =
      typeof id === 'string' && isCampaignId(id)
        ? await client
            .GET('/api/v1/campaigns/{id}', {
              cache: 'no-store',
              params: { path: { id }, query: { page: pageNumber(history) } },
            })
            .catch(() => null)
        : null;
    const campaign = result?.data;
    if (salesManagementId) {
      if (campaign && (campaign.managementPurpose !== 'SALES' || campaign.activityVersion !== 2))
        notFound();
      if (!campaign && result?.response.status === 404) notFound();
      if (campaign?.status === 'DRAFT')
        redirect(campaignsPath('sales', { ...listQuery, id: campaign.id, step: 'review' }));
    }
    const activityView = campaign && campaignDetailView(campaign);
    if (!section && activityView) redirect(campaignsPath(activityView, params));
    if (festivalManagementId) {
      if ((campaign && campaign.kind !== 'FESTIVAL') || result?.response.status === 404) notFound();
      if (campaign?.status === 'DRAFT')
        redirect(campaignsPath('festivals', { ...listQuery, id: campaign.id, step: 'review' }));
    } else if (campaign?.kind === 'FESTIVAL' && campaign.status !== 'DRAFT') {
      redirect(festivalManagementPath(campaign.id, { ...query, id: undefined, create: undefined }));
    }
    if (campaign?.marketing) {
      returnView = 'marketing';
      const listPath = campaignsHref('marketing', listPage, filters);
      const detailPath = campaignsHref('marketing', listPage, { ...filters, id: campaign.id });
      const reportPath = `/growth/campaigns/${encodeURIComponent(campaign.trackingId)}`;
      const canEdit = canWrite && campaign.status === 'DRAFT';
      const editing = edit === '1' && canEdit;
      const copying = copy === '1' && canWrite && !editing;
      const tracking = step === 'links' && canWrite && !editing && !copying;
      const canDiscard = canEdit && campaign.mayDiscardDraft === true;
      const performance =
        canReadFinance && !editing && !tracking && !copying
          ? await loadCampaignPerformance(campaign.trackingId, parseGrowthFilters({}))
          : null;
      const mediaCost = performance?.report?.budget?.lifetimeMediaSpendToman;
      const { destinationPath, relatedFestivalId, relatedSalesCampaignId } = campaign.marketing;
      content = (
        <>
          <nav className="flex flex-wrap gap-2" aria-label="مدیریت کمپین بازاریابی">
            <ButtonLink
              href={detailPath}
              variant={!editing && !tracking && !copying ? 'secondary' : 'outline'}
              aria-current={!editing && !tracking && !copying ? 'page' : undefined}
            >
              جزئیات و وضعیت
            </ButtonLink>
            {canEdit && (
              <ButtonLink
                href={`${detailPath}&edit=1`}
                variant={editing ? 'secondary' : 'outline'}
                aria-current={editing ? 'page' : undefined}
              >
                ویرایش پیش‌نویس
              </ButtonLink>
            )}
            {canWrite && (
              <ButtonLink
                href={`${detailPath}&copy=1`}
                variant={copying ? 'secondary' : 'outline'}
                aria-current={copying ? 'page' : undefined}
              >
                تکثیر کمپین
              </ButtonLink>
            )}
            {canWrite && (
              <ButtonLink
                href={`${detailPath}&step=links`}
                variant={tracking ? 'secondary' : 'outline'}
                aria-current={tracking ? 'page' : undefined}
              >
                لینک ردیابی
              </ButtonLink>
            )}
            {canReadFinance && (
              <ButtonLink href={reportPath} variant="outline">
                گزارش عملکرد و هزینه‌ها
              </ButtonLink>
            )}
            {canDiscard && !editing && !tracking && !copying && (
              <CampaignDraftDiscard
                id={campaign.id}
                revision={campaign.revision}
                listPath={listPath}
              />
            )}
          </nav>
          {editing ? (
            <MarketingCampaignEditor
              key={campaign.revision}
              campaign={campaign}
              listQuery={listQuery}
            />
          ) : copying ? (
            <MarketingCampaignEditor copyFrom={campaign} listQuery={listQuery} />
          ) : tracking ? (
            campaign.channel === 'direct' || campaign.channel === 'none' ? (
              <Alert tone="info">
                برای کانال مستقیم از مسیر مقصد <bdi>{destinationPath}</bdi> استفاده کنید. ترافیک
                مستقیم بدون پارامتر ردیابی ثبت می‌شود.
              </Alert>
            ) : (
              <CampaignLinkBuilder
                fixedDestination
                campaignName={campaign.name}
                campaignStatus={campaignStatusLabels[campaign.status]}
                canReadReports={canReadFinance}
                campaign={{
                  destination: destinationPath,
                  campaignId: campaign.trackingId,
                  campaign: campaign.trackingLabel,
                  medium: campaign.channel,
                }}
              />
            )
          ) : (
            <>
              <Card
                title="مقصد و هزینهٔ کمپین"
                action={
                  canWriteCosts ? (
                    <ButtonLink
                      variant="outline"
                      size="sm"
                      href={`/growth?${new URLSearchParams({ campaignId: campaign.trackingId, medium: campaign.channel })}#cost-history`}
                    >
                      ثبت هزینه یا اصلاحیه
                    </ButtonLink>
                  ) : undefined
                }
              >
                <dl className="grid gap-3 text-sm sm:grid-cols-3">
                  <div className="min-w-0 [overflow-wrap:anywhere]">
                    <dt>مسیر مقصد</dt>
                    <dd>
                      <bdi>{destinationPath}</bdi>
                    </dd>
                  </div>
                  <div>
                    <dt>بودجهٔ برنامه‌ریزی‌شدهٔ تبلیغات</dt>
                    <dd>{formatAdminToman(campaign.budgetToman)}</dd>
                  </div>
                  {canReadFinance && (
                    <div>
                      <dt>هزینهٔ تبلیغات ثبت‌شده</dt>
                      <dd>
                        {performance?.report ? (
                          mediaCost == null ? (
                            'ثبت نشده'
                          ) : (
                            formatAdminToman(mediaCost)
                          )
                        ) : (
                          <span className="text-[var(--admin-color-danger)]">
                            دریافت هزینه ممکن نشد
                          </span>
                        )}
                      </dd>
                      {!performance?.report && (
                        <a className="mt-1 inline-block text-xs underline" href={detailPath}>
                          تلاش برای دریافت دوباره
                        </a>
                      )}
                    </div>
                  )}
                </dl>
                {(relatedFestivalId || relatedSalesCampaignId) && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {relatedFestivalId && (
                      <ButtonLink
                        href={campaignsHref('festivals', 1, { id: relatedFestivalId })}
                        size="sm"
                        variant="outline"
                      >
                        جشنوارهٔ مرتبط
                      </ButtonLink>
                    )}
                    {relatedSalesCampaignId && (
                      <ButtonLink
                        href={campaignsHref('sales', 1, { id: relatedSalesCampaignId })}
                        size="sm"
                        variant="outline"
                      >
                        پیشنهاد فروش مرتبط
                      </ButtonLink>
                    )}
                  </div>
                )}
              </Card>
              <CampaignDetailView
                key={campaign.revision}
                campaign={campaign}
                canWrite={canWrite}
                listQuery={listQuery}
                detailPath={detailPath}
              />
            </>
          )}
        </>
      );
    } else if (campaign?.kind === 'FESTIVAL') {
      returnView = 'festivals';
      const festivalPanel =
        edit === '1' && campaign.status === 'DRAFT'
          ? 'basics'
          : step === 'links' && canWrite
            ? 'links'
            : step === 'orders' && festivalManagementId
              ? 'orders'
              : step === 'operations'
                ? 'operations'
                : (festivalStep(step) ?? (festivalManagementId ? 'overview' : 'review'));
      content = (
        <FestivalWizard
          canWriteBasePrice={canWriteBasePrice}
          campaign={campaign}
          client={client}
          accountId={user.id}
          listQuery={listQuery}
          step={festivalPanel}
          management={Boolean(festivalManagementId)}
          operations={
            festivalPanel === 'operations'
              ? await campaignOperations(campaign, 'festivals')
              : festivalPanel === 'orders' || (festivalPanel === 'overview' && canReadOperations)
                ? await campaignOperations(campaign, 'festivals', festivalPanel)
                : undefined
          }
          canWrite={canWrite}
          canReadOperations={canReadOperations}
          canReadFinance={canReadFinance}
          activity={params.activity}
          offerStep={params.offerStep}
          activityHistoryPage={pageNumber(history)}
        />
      );
    } else if (
      campaign?.managementPurpose === 'SALES' &&
      campaign.activityVersion === 2 &&
      campaign.status === 'DRAFT' &&
      step !== 'operations' &&
      step !== 'links'
    ) {
      returnView = 'sales';
      content = (
        <SalesOfferWizard
          canWriteBasePrice={canWriteBasePrice}
          accountId={user.id}
          client={client}
          campaign={campaign}
          requestedStep={step}
          editing={edit === '1' && canWrite}
          canWrite={canWrite}
          canReadOperations={canReadOperations}
          canReadFinance={canReadFinance}
          listQuery={listQuery}
        />
      );
    } else if (campaign) {
      const isSalesOffer = campaign.managementPurpose === 'SALES';
      const v2Sales = isSalesOffer && campaign.activityVersion === 2;
      const canConfigureLanding = !isSalesOffer && campaign.kind !== 'MARKETING';
      const canBuildLinks = canWrite;
      const [promotion, landing, festival] =
        step !== 'operations' && !(edit === '1' && canWrite && campaign.status === 'DRAFT')
          ? await Promise.all([
              step !== 'links' || !canBuildLinks
                ? client
                    .GET('/api/v1/promotions/{campaignId}', {
                      params: { path: { campaignId: campaign.id } },
                      cache: 'no-store',
                    })
                    .catch(() => null)
                : null,
              canConfigureLanding
                ? client
                    .GET('/api/v1/campaigns/{id}/landing', {
                      params: { path: { id: campaign.id } },
                      cache: 'no-store',
                    })
                    .catch(() => null)
                : null,
              step === 'landing' && canConfigureLanding
                ? client
                    .GET('/api/v1/campaigns/{id}/design', {
                      params: { path: { id: campaign.id } },
                      cache: 'no-store',
                    })
                    .catch(() => null)
                : null,
            ])
          : [null, null, null];
      const editing = edit === '1' && canWrite && campaign.status === 'DRAFT';
      const currentStep =
        step === 'operations' ||
        (step === 'sales-page' && v2Sales && campaign.status !== 'DRAFT') ||
        (step === 'landing' && canConfigureLanding) ||
        step === 'promotion' ||
        (step === 'links' && canBuildLinks)
          ? step
          : 'review';
      const management = v2Sales && campaign.status !== 'DRAFT';
      const url = management
        ? salesCampaignManagementPath(campaign.id, { ...listQuery, step: 'review' })
        : campaignsHref(returnView, listPage, { id: campaign.id, ...filters });
      const salesPage =
        v2Sales && (currentStep === 'sales-page' || currentStep === 'links')
          ? await client
              .GET('/api/v1/campaigns/{id}/sales-page', {
                params: { path: { id: campaign.id } },
                cache: 'no-store',
              })
              .catch(() => null)
          : null;
      let panel;
      if (editing) {
        panel = (
          <CampaignEditor
            key={`${campaign.id}-${campaign.revision}`}
            campaign={campaign}
            listQuery={listQuery}
          />
        );
      } else if (currentStep === 'operations') {
        panel = await campaignOperations(campaign, returnView);
      } else if (currentStep === 'sales-page') {
        panel = salesPage?.data ? (
          <SalesCampaignPageEditor
            key={`sales-page-${salesPage.data.revision}`}
            campaign={campaign}
            editor={salesPage.data}
            canWrite={canWrite}
          />
        ) : (
          <Alert tone="danger" action={<RetryButton />}>
            دریافت تنظیمات صفحهٔ عمومی ممکن نشد.
          </Alert>
        );
      } else if (currentStep === 'landing') {
        panel =
          landing?.data?.landing && festival?.data ? (
            <FestivalWorkspace
              key={`${campaign.id}-${landing.data.revision}-${festival.data.revision}`}
              campaign={campaign}
              landing={landing.data}
              festival={festival.data}
              canWrite={canWrite}
            />
          ) : landing?.data ? (
            <>
              <CampaignLandingEditor
                key={`landing-${campaign.id}-${landing.data.revision}`}
                campaign={campaign}
                editor={landing.data}
                canWrite={canWrite}
              />
              {landing.data.landing && <Alert tone="danger">دریافت طرح جشنواره ممکن نشد.</Alert>}
            </>
          ) : (
            <Alert tone="danger">دریافت تنظیمات صفحهٔ کمپین ممکن نشد.</Alert>
          );
      } else if (currentStep === 'promotion') {
        panel = (
          <CampaignSalesPanel
            canWriteBasePrice={canWriteBasePrice}
            campaign={campaign}
            rule={promotion?.data?.rule}
            canWrite={canWrite}
          />
        );
      } else if (currentStep === 'links') {
        const destination =
          (campaign.status === 'ACTIVE' ? salesPage?.data?.page?.slug : undefined) ??
          landing?.data?.landing?.slug;
        panel = (
          <CampaignLinkBuilder
            campaignName={campaign.name}
            campaignStatus={campaignStatusLabels[campaign.status]}
            canReadReports={canReadFinance}
            campaign={{
              destination: destination
                ? `/campaigns/${destination}`
                : (campaign.ctaPath ?? '/products'),
              campaignId: campaign.trackingId,
              campaign: campaign.trackingLabel,
              medium: isSalesOffer ? '' : campaign.channel,
            }}
          />
        );
      } else {
        panel = (
          <>
            <CampaignBudgetReview
              key={`budget-${campaign.revision}`}
              campaign={campaign}
              rule={promotion?.data?.rule ?? null}
            />
            {!promotion?.data && <Alert tone="danger">دریافت قانون تخفیف ممکن نشد.</Alert>}
            <CampaignDetailView
              key={`${campaign.id}-${campaign.revision}`}
              campaign={campaign}
              canWrite={canWrite}
              listQuery={listQuery}
              detailPath={url}
            />
          </>
        );
      }
      const steps = [
        ...(canReadOperations ? [{ id: 'operations', title: 'مرکز عملیات' }] : []),
        ...(canConfigureLanding ? [{ id: 'landing', title: 'صفحه و مجموعه' }] : []),
        { id: 'promotion', title: isSalesOffer ? 'تخفیف، سهمیه و پیش‌نمایش' : 'قانون و کوپن' },
        {
          id: 'review',
          title: management
            ? 'وضعیت و سابقه'
            : isSalesOffer
              ? 'تأیید و زمان‌بندی'
              : 'پیش‌نمایش و انتشار',
        },
        ...(management ? [{ id: 'sales-page', title: 'صفحهٔ عمومی' }] : []),
        ...(canBuildLinks ? [{ id: 'links', title: 'لینک ردیابی' }] : []),
      ];
      content = (
        <>
          {management && (
            <h2 className="break-words text-lg font-bold">مدیریت پیشنهاد فروش · {campaign.name}</h2>
          )}
          <nav
            className="flex flex-wrap gap-2"
            aria-label={management ? 'مدیریت پیشنهاد فروش' : 'مراحل کمپین'}
          >
            {campaign.status === 'DRAFT' && canWrite && (
              <ButtonLink
                href={`${url}&edit=1`}
                variant={editing ? 'secondary' : 'outline'}
                aria-current={editing ? 'step' : undefined}
              >
                {isSalesOffer ? 'اطلاعات و زمان‌بندی پیشنهاد' : 'اطلاعات کمپین'}
              </ButtonLink>
            )}
            {steps.map(({ id, title }) => (
              <ButtonLink
                key={id}
                href={
                  management
                    ? salesCampaignManagementPath(campaign.id, { ...listQuery, step: id })
                    : `${url}&step=${id}`
                }
                variant={!editing && currentStep === id ? 'secondary' : 'outline'}
                aria-current={!editing && currentStep === id ? 'step' : undefined}
              >
                {title}
              </ButtonLink>
            ))}
          </nav>
          {currentStep !== 'operations' && canReadFinance && (
            <ButtonLink
              href={`/growth/campaigns/${encodeURIComponent(campaign.trackingId)}`}
              variant="outline"
              size="sm"
            >
              گزارش عملکرد کمپین
            </ButtonLink>
          )}
          {panel}
        </>
      );
    } else {
      content = (
        <Alert tone="danger">
          {result?.response.status === 404 ? 'کمپین پیدا نشد.' : 'دریافت کمپین ممکن نشد.'}
        </Alert>
      );
    }
  } else {
    const result = await client
      .GET('/api/v1/campaigns', {
        cache: 'no-store',
        params: { query: { page: listPage, view: listView, management: '1', ...filters } },
      })
      .catch(() => null);
    const list = result?.data;
    content = list ? (
      <CampaignManagementList
        list={list}
        section={listView}
        filters={filters}
        accountId={user.id}
        canWrite={canWrite}
        canReadOperations={canReadOperations}
        canReadFinance={canReadFinance}
      />
    ) : (
      <Alert tone="danger" action={result?.response.status === 400 ? undefined : <RetryButton />}>
        {result?.response.status === 400
          ? 'فیلترها را بررسی کنید. پایان بازه باید پس از آغاز آن باشد.'
          : 'دریافت فهرست کمپین‌ها ممکن نشد.'}
      </Alert>
    );
  }

  const selectedView = listView ? listViews[listView] : undefined;
  return (
    <main className="admin-container min-w-0 space-y-5 py-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <h1 className="text-xl font-bold">
            {showingList ? (selectedView?.title ?? 'نمای کلی بازاریابی') : 'جشنواره‌ها و کمپین‌ها'}
          </h1>
          {showingList && selectedView && (
            <p className="text-sm text-[var(--admin-color-muted)]">{selectedView.description}</p>
          )}
        </div>
        {!showingList ? (
          <ButtonLink href={campaignListPath(returnView, listQuery)} variant="outline">
            {returnView ? `بازگشت به ${listViews[returnView].title}` : 'بازگشت به فهرست کمپین‌ها'}
          </ButtonLink>
        ) : (
          <div className="flex flex-wrap gap-2">
            {listView === 'festivals' && (
              <ButtonLink href={festivalThemesPath} variant="outline">
                کتابخانهٔ تم‌ها
              </ButtonLink>
            )}
            {canWrite &&
              campaignCreateActions
                .filter(({ section }) => !listView || listView === section)
                .map(({ section, create, label }) => (
                  <ButtonLink
                    key={section}
                    href={campaignsHref(section, listPage, {
                      ...(listView ? filters : {}),
                      create,
                    })}
                  >
                    {label}
                  </ButtonLink>
                ))}
          </div>
        )}
      </header>
      {showingList && (
        <CampaignListFilters key={JSON.stringify(filters)} section={listView} filters={filters} />
      )}
      {content}
    </main>
  );
}
