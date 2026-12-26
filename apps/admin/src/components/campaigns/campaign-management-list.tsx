import type { components } from '@hamidian/contracts';
import Link from 'next/link';

import { Badge } from '@/components/ui/badge';
import { ButtonLink } from '@/components/ui/button';
import type { DataTableColumn } from '@/components/ui/data-table';
import { ResponsiveDataView } from '@/components/ui/responsive-data-view';
import {
  campaignKindLabels,
  campaignStatusLabels,
  type CampaignSummary,
} from '@/lib/campaigns/campaign-model';
import {
  campaignDetailView,
  campaignListPath,
  campaignsPath,
  salesCampaignManagementPath,
  festivalManagementPath,
  type CampaignListView,
} from '@/lib/campaigns/campaign-routes';
import {
  formatAdminInteger,
  formatAdminToman,
  toPersianDigits,
} from '@/lib/presentation/formatters';
import { CampaignListActions } from './campaign-list-actions';
import { FestivalDraftLink } from './festival-wizard-navigation';
import { SalesOfferDraftLink } from './sales-offer-wizard-navigation';

type List = components['schemas']['CampaignListDto'];

export function CampaignManagementList({
  list,
  section,
  filters,
  accountId,
  canWrite,
  canReadOperations,
  canReadFinance,
}: {
  list: List;
  section?: CampaignListView;
  filters: Record<string, string>;
  accountId: string;
  canWrite: boolean;
  canReadOperations: boolean;
  canReadFinance: boolean;
}) {
  const { items, page, hasMore, counts } = list;
  const listQuery = { ...filters, ...(page > 1 ? { page: String(page) } : {}) };
  const date = (value: string) => <bdi dir="ltr">{toPersianDigits(value)}</bdi>;
  const state = (row: CampaignSummary) => (
    <Badge tone={row.status === 'ACTIVE' ? 'success' : 'neutral'}>
      {row.archivedAt ? 'بایگانی‌شده' : campaignStatusLabels[row.status]}
    </Badge>
  );
  const rowLinks = (row: CampaignSummary) => {
    const festival = row.kind === 'FESTIVAL';
    const sales = row.managementPurpose === 'SALES';
    const marketing = row.activityRole === 'MARKETING';
    const view = section ?? campaignDetailView(row);
    const managementPath =
      row.status === 'DRAFT'
        ? undefined
        : festival
          ? festivalManagementPath
          : sales && row.activityVersion === 2
            ? salesCampaignManagementPath
            : undefined;
    const review = managementPath
      ? managementPath(row.id, { ...listQuery, step: 'review' })
      : campaignsPath(view, { ...listQuery, id: row.id, ...(festival ? { step: 'basics' } : {}) });
    const detail = festival && managementPath ? managementPath(row.id, listQuery) : review;
    const operations = managementPath
      ? festival
        ? detail
        : managementPath(row.id, { ...listQuery, step: 'operations' })
      : campaignsPath(view, { ...listQuery, id: row.id, step: 'operations' });
    return { festival, sales, marketing, view, detail, review, operations };
  };
  const name = (row: CampaignSummary) => {
    const { festival, sales, detail } = rowLinks(row);
    return festival && row.status === 'DRAFT' ? (
      <FestivalDraftLink accountId={accountId} id={row.id} name={row.name} listQuery={listQuery} />
    ) : sales && row.activityVersion === 2 && row.status === 'DRAFT' ? (
      <SalesOfferDraftLink
        accountId={accountId}
        id={row.id}
        name={row.name}
        listQuery={listQuery}
      />
    ) : (
      <Link
        href={detail}
        className="font-semibold underline-offset-4 [overflow-wrap:anywhere] hover:underline"
      >
        {row.name}
      </Link>
    );
  };
  const kind = (row: CampaignSummary) =>
    row.managementPurpose === 'SALES'
      ? 'پیشنهاد فروش'
      : section === 'sales'
        ? row.kind === 'MARKETING'
          ? 'بازاریابی و فروش'
          : 'کمپین فروش'
        : campaignKindLabels[row.kind];
  const salesDetails = ({ salesDetails: details }: CampaignSummary) =>
    details && (
      <div className="mt-1 grid gap-1 text-xs text-[var(--admin-color-muted)]">
        <span>
          {details.allProducts
            ? 'همهٔ محصولات'
            : details.selectedProducts || details.selectedCategories
              ? `${formatAdminInteger(details.selectedProducts)} محصول و ${formatAdminInteger(details.selectedCategories)} دسته`
              : 'محدودهٔ محصولات تعیین نشده'}
        </span>
        <span>سقف بودجهٔ تخفیف {formatAdminToman(details.discountBudgetToman)}</span>
        <span>{formatAdminInteger(details.quotaProducts)} محصول دارای سهمیه</span>
      </div>
    );
  const actions = (row: CampaignSummary) => {
    const { festival, sales, marketing, view, detail, review, operations } = rowLinks(row);
    const links = [{ label: 'مشاهدهٔ جزئیات', href: detail }];
    if (canReadOperations && !marketing && row.status !== 'DRAFT')
      links.push({ label: 'مرکز عملیات', href: operations });
    if (canWrite && row.status === 'DRAFT' && !row.archivedAt)
      links.push({ label: 'ویرایش پیش‌نویس', href: `${detail}&edit=1` });
    if (canWrite && ['APPROVED', 'SCHEDULED', 'ACTIVE', 'PAUSED'].includes(row.status))
      links.push({ label: 'مدیریت وضعیت', href: `${review}#campaign-actions` });
    if (canWrite && (festival || sales || marketing) && row.status === 'ACTIVE')
      links.push({ label: 'ویرایش فعالیت فعال', href: `${review}#campaign-live-edit` });
    if (canWrite && marketing)
      links.push({
        label: 'تکثیر به پیش‌نویس',
        href: campaignsPath('marketing', { ...listQuery, id: row.id, copy: '1' }),
      });
    if (canReadFinance && festival)
      links.push({
        label: 'گزارش عملکرد',
        href: `/growth/festivals/${encodeURIComponent(row.id)}`,
      });
    return (
      <CampaignListActions
        campaign={row}
        links={links}
        listPath={campaignListPath(view, listQuery)}
        listQuery={listQuery}
        copyView={canWrite ? (festival ? 'festivals' : sales ? 'sales' : undefined) : undefined}
        canArchive={
          canWrite && (festival || sales || marketing) && row.status === 'ENDED' && !row.archivedAt
        }
        canDiscard={canWrite && row.mayDiscardDraft === true}
      />
    );
  };
  const columns: DataTableColumn<CampaignSummary>[] = [
    {
      id: 'name',
      header: 'نام و نوع فعالیت',
      cell: (row) => (
        <>
          {name(row)}
          <p className="mt-1 text-xs text-[var(--admin-color-muted)]">{kind(row)}</p>
          {salesDetails(row)}
        </>
      ),
    },
    { id: 'status', header: 'وضعیت', cell: state },
    { id: 'start', header: 'آغاز به وقت تهران', cell: (row) => date(row.startsTehran) },
    { id: 'end', header: 'پایان به وقت تهران', cell: (row) => date(row.endsTehran) },
    { id: 'actions', header: 'اقدامات', cell: actions },
  ];

  return (
    <section aria-label="فهرست مدیریت فعالیت‌ها" className="min-w-0 space-y-3">
      {counts && (
        <dl aria-label="تعداد فعالیت‌ها در نتایج فیلتر" className="grid gap-2 sm:grid-cols-3">
          {(
            [
              ['کل نتایج', counts.total],
              ['فعال', counts.active],
              ['پیش‌نویس', counts.drafts],
            ] as const
          ).map(([label, count]) => (
            <div
              key={label}
              className="flex items-center justify-between gap-2 rounded-lg border border-[var(--admin-color-border)] bg-[var(--admin-color-surface)] px-4 py-3 text-sm"
            >
              <dt>{label}</dt>
              <dd className="font-semibold tabular-nums">{formatAdminInteger(count)}</dd>
            </div>
          ))}
        </dl>
      )}
      <ResponsiveDataView
        caption="فعالیت‌های کمپین"
        mobileLabel="کارت‌های فعالیت کمپین"
        columns={columns}
        rows={items}
        getRowKey={({ id }) => id}
        emptyTitle={
          Object.keys(filters).length
            ? 'فعالیتی مطابق این فیلترها پیدا نشد'
            : 'فعالیتی برای نمایش وجود ندارد'
        }
        emptyAction={
          Object.keys(filters).length ? (
            <ButtonLink href={campaignListPath(section)} variant="outline">
              نمایش همهٔ فعالیت‌ها
            </ButtonLink>
          ) : undefined
        }
        renderMobileCard={(row) => (
          <article className="space-y-3 rounded-lg border border-[var(--admin-color-border)] bg-[var(--admin-color-surface)] p-3 text-sm">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                {name(row)}
                <p className="mt-1 text-xs text-[var(--admin-color-muted)]">{kind(row)}</p>
              </div>
              {state(row)}
            </div>
            <dl className="grid gap-1 text-xs">
              <div className="flex flex-wrap justify-between gap-1">
                <dt>آغاز به وقت تهران</dt>
                <dd>{date(row.startsTehran)}</dd>
              </div>
              <div className="flex flex-wrap justify-between gap-1">
                <dt>پایان به وقت تهران</dt>
                <dd>{date(row.endsTehran)}</dd>
              </div>
            </dl>
            {salesDetails(row)}
            {actions(row)}
          </article>
        )}
      />
      {page > 1 || hasMore ? (
        <nav aria-label="صفحات کمپین‌ها" className="flex flex-wrap items-center gap-3 text-sm">
          {page > 1 && (
            <ButtonLink
              href={campaignListPath(section, {
                ...filters,
                page: page > 2 ? String(page - 1) : undefined,
              })}
              variant="outline"
              size="sm"
            >
              صفحهٔ قبل
            </ButtonLink>
          )}
          <span>صفحهٔ {formatAdminInteger(page)}</span>
          {hasMore && page < 10_000 && (
            <ButtonLink
              href={campaignListPath(section, { ...filters, page: String(page + 1) })}
              variant="outline"
              size="sm"
            >
              صفحهٔ بعد
            </ButtonLink>
          )}
        </nav>
      ) : null}
    </section>
  );
}
