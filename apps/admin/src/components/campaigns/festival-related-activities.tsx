'use client';

import type { components } from '@hamidian/contracts';
import { useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button, ButtonLink } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/form-control';
import { campaignError, campaignMessage } from '@/lib/campaigns/campaign-api-errors';
import { campaignStatusLabels } from '@/lib/campaigns/campaign-model';
import {
  campaignsPath,
  festivalManagementPath,
  salesCampaignManagementPath,
} from '@/lib/campaigns/campaign-routes';
import { useCampaignSelection } from '@/lib/campaigns/campaign-selection';
import { salesOfferStepHref } from '@/lib/campaigns/sales-offer-wizard';
import { formatAdminToman } from '@/lib/presentation/formatters';

type Activities = components['schemas']['CampaignRelatedActivitiesDto'];
type Activity = Activities['items'][number];

export function FestivalRelatedActivities({
  id,
  role,
  editable,
  listQuery,
  management = false,
}: {
  id: string;
  role: 'SALES' | 'MARKETING';
  editable: boolean;
  listQuery?: Record<string, string>;
  management?: boolean;
}) {
  const sales = role === 'SALES';
  const [page, setPage] = useState(1);
  const [optionsPage, setOptionsPage] = useState(1);
  const [expanded, setExpanded] = useState(false);
  const [query, setQuery] = useState('');
  const [pending, setPending] = useState<string>();
  const [error, setError] = useState('');
  const endpoint = `/api/campaigns/${id}/relationships`;
  const linked = useCampaignSelection<Activities>(
    `${endpoint}?${new URLSearchParams({ role, page: String(page) })}`,
  );
  const available = useCampaignSelection<Activities>(
    editable && expanded
      ? `${endpoint}?${new URLSearchParams({ role, selection: 'available', page: String(optionsPage), q: query.trim() })}`
      : null,
    250,
  );

  async function link(activity: Activity, attach: boolean) {
    if (!editable || pending) return;
    setPending(activity.id);
    setError('');
    try {
      const response = await fetch(`/api/campaigns/${activity.id}/relationships`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          expectedRevision: activity.revision,
          requestId: crypto.randomUUID(),
          reason: attach ? 'اتصال از ویزارد جشنواره' : 'قطع ارتباط از ویزارد جشنواره',
          [sales ? 'salesFestivalId' : 'relatedFestivalId']: attach ? id : null,
        }),
      });
      if (!response.ok) throw new Error(await campaignError(response));
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : 'ارتباط با جشنواره ذخیره نشد.');
    } finally {
      setPending(undefined);
      linked.retry();
      available.retry();
    }
  }

  const totals = linked.data?.totals;
  return (
    <Card
      title={sales ? 'پیشنهادهای فروش جشنواره' : 'بازاریابی اختیاری'}
      description={
        sales
          ? 'جشنواره می‌تواند بدون تخفیف منتشر شود. بودجه و سهمیه روی خود پیشنهادها ثبت می‌شوند.'
          : management
            ? 'فعالیت‌های بازاریابی مرتبط با این جشنواره'
            : 'پیش از بازبینی می‌توانید از این مرحله عبور کنید.'
      }
    >
      <div className="space-y-4">
        {totals && (
          <dl className="grid gap-3 text-sm sm:grid-cols-2">
            <div>
              <dt>جمع سقف بودجهٔ پیشنهادهای فروش</dt>
              <dd className="font-semibold">{formatAdminToman(totals.salesBudgetToman)}</dd>
            </div>
            <div>
              <dt>جمع هزینهٔ برنامه‌ریزی‌شدهٔ بازاریابی</dt>
              <dd className="font-semibold">
                {formatAdminToman(totals.plannedMarketingCostToman)}
              </dd>
            </div>
            {totals.recordedMarketingCostToman !== undefined && (
              <div>
                <dt>هزینهٔ ثبت‌شدهٔ بازاریابی</dt>
                <dd>
                  {totals.recordedMarketingCostToman === null
                    ? 'هزینه‌ای ثبت نشده است'
                    : formatAdminToman(totals.recordedMarketingCostToman)}
                </dd>
              </div>
            )}
          </dl>
        )}
        {error && <Alert tone="danger">{error}</Alert>}
        {linked.loading && (
          <p role="status" className="text-sm">
            در حال دریافت فعالیت‌های مرتبط…
          </p>
        )}
        {linked.failed && (
          <Alert
            tone="danger"
            action={
              <Button variant="outline" size="sm" onClick={linked.retry}>
                تلاش دوباره
              </Button>
            }
          >
            دریافت فعالیت‌های مرتبط ممکن نشد.
          </Alert>
        )}
        {linked.data?.items.length === 0 && (
          <p className="text-sm">فعالیتی در این صفحه ثبت نشده است.</p>
        )}
        {!!linked.data?.items.length && (
          <ul className="divide-y divide-[var(--admin-color-border)]">
            {linked.data.items.map((item) => {
              const href = sales
                ? management
                  ? festivalManagementPath(id, {
                      ...listQuery,
                      step: 'promotion',
                      activity: item.id,
                    })
                  : item.status === 'DRAFT'
                    ? salesOfferStepHref(item.id, undefined, listQuery, id)
                    : salesCampaignManagementPath(item.id)
                : campaignsPath('marketing', { id: item.id });
              const directlyRelated = item.relationships.includes(
                sales ? 'SALES_OFFER' : 'DIRECT_MARKETING',
              );
              return (
                <li
                  key={item.id}
                  className="flex flex-wrap items-start justify-between gap-2 py-2 text-sm"
                >
                  <div className="min-w-0">
                    <ButtonLink
                      variant="ghost"
                      size="sm"
                      href={href}
                      className="max-w-full whitespace-normal text-start [overflow-wrap:anywhere]"
                    >
                      {item.name}
                    </ButtonLink>
                    <p>{campaignStatusLabels[item.status]}</p>
                    {item.warnings?.map((message) => (
                      <p key={message} className="text-[var(--admin-color-warning)]">
                        {campaignMessage(message, 'زمان یا دامنهٔ این فعالیت را بررسی کنید.')}
                      </p>
                    ))}
                  </div>
                  {editable && item.status === 'DRAFT' && directlyRelated && (
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={Boolean(pending)}
                      onClick={() => void link(item, false)}
                    >
                      قطع ارتباط
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        {(page > 1 || linked.data?.hasMore) && (
          <div className="flex gap-2">
            <Button
              size="sm"
              variant="outline"
              disabled={page === 1}
              onClick={() => setPage(page - 1)}
            >
              صفحهٔ قبل
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={!linked.data?.hasMore}
              onClick={() => setPage(page + 1)}
            >
              صفحهٔ بعد
            </Button>
          </div>
        )}
        {editable && (
          <div className="space-y-3">
            <ButtonLink
              href={
                sales
                  ? salesOfferStepHref('new', undefined, listQuery, id)
                  : campaignsPath('festivals', {
                      ...listQuery,
                      id,
                      step: 'marketing',
                      activity: 'new',
                    })
              }
              size="sm"
            >
              {sales ? 'ساخت پیشنهاد فروش' : 'ساخت کمپین بازاریابی'}
            </ButtonLink>
            <details
              onToggle={(event) => setExpanded(event.currentTarget.open)}
              className="space-y-2 rounded-md border border-[var(--admin-color-border)] p-3"
            >
              <summary className="cursor-pointer text-sm font-semibold">
                {sales ? 'انتخاب پیشنهاد فروش موجود' : 'انتخاب کمپین بازاریابی موجود'}
              </summary>
              <Input
                type="search"
                aria-label="جست‌وجوی پیش‌نویس قابل اتصال"
                maxLength={96}
                value={query}
                onChange={(event) => {
                  setOptionsPage(1);
                  setQuery(event.currentTarget.value);
                }}
              />
              {available.loading && (
                <p role="status" className="text-sm">
                  در حال دریافت پیش‌نویس‌ها…
                </p>
              )}
              {available.failed && (
                <Alert
                  tone="danger"
                  action={
                    <Button variant="outline" size="sm" onClick={available.retry}>
                      تلاش دوباره
                    </Button>
                  }
                >
                  دریافت پیش‌نویس‌ها ممکن نشد.
                </Alert>
              )}
              {available.data?.items.length === 0 && (
                <p className="text-sm">پیش‌نویس قابل اتصالی پیدا نشد.</p>
              )}
              {!!available.data?.items.length && (
                <ul className="space-y-2">
                  {available.data.items.map((item) => (
                    <li
                      key={item.id}
                      className="flex flex-wrap items-center justify-between gap-2 text-sm"
                    >
                      <span className="[overflow-wrap:anywhere]">{item.name}</span>
                      {item.warnings?.map((message) => (
                        <span key={message}>
                          {campaignMessage(message, 'زمان یا دامنهٔ این فعالیت را بررسی کنید.')}
                        </span>
                      ))}
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={Boolean(pending)}
                        onClick={() => void link(item, true)}
                      >
                        اتصال به جشنواره
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
              {(optionsPage > 1 || available.data?.hasMore) && (
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={optionsPage === 1}
                    onClick={() => setOptionsPage(optionsPage - 1)}
                  >
                    پیش‌نویس‌های قبلی
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={!available.data?.hasMore}
                    onClick={() => setOptionsPage(optionsPage + 1)}
                  >
                    پیش‌نویس‌های بعدی
                  </Button>
                </div>
              )}
            </details>
          </div>
        )}
      </div>
    </Card>
  );
}
