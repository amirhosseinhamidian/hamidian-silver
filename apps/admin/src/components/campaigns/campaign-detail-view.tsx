'use client';

import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';

import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button, ButtonLink } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { DualCalendarPicker } from '@/components/ui/dual-calendar-picker';
import { campaignError, campaignMessage } from '@/lib/campaigns/campaign-api-errors';
import {
  campaignActionLabels,
  campaignKindLabels,
  campaignStatusLabels,
  marketingChannels,
  type CampaignAction,
  type CampaignDetail,
} from '@/lib/campaigns/campaign-model';
import {
  formatAdminDateTime,
  formatAdminInteger,
  formatAdminToman,
  toPersianDigits,
} from '@/lib/presentation/formatters';

import { CampaignPreview } from './campaign-preview';

const statusActions: Record<CampaignDetail['status'], readonly CampaignAction[]> = {
  DRAFT: ['APPROVE'],
  APPROVED: ['SCHEDULE', 'REOPEN', 'END'],
  SCHEDULED: ['PAUSE', 'END'],
  ACTIVE: ['PAUSE', 'END'],
  PAUSED: ['RESUME', 'REOPEN', 'END'],
  ENDED: [],
};

const historyLabels: Record<string, string> = {
  ...campaignActionLabels,
  CREATE: 'ایجاد پیش‌نویس',
  EDIT: 'ویرایش پیش‌نویس',
  CLASSIFY_FESTIVAL: 'ثبت به‌عنوان جشنوارهٔ فروش',
  PUBLISH: 'انتشار خودکار',
  PUBLICATION_BLOCKED: 'توقف انتشار خودکار به‌دلیل خطای اعتبارسنجی',
  EXPIRE: 'پایان خودکار',
  FESTIVAL_PAUSE: 'توقف همراه جشنواره',
  FESTIVAL_RESUME: 'زمان‌بندی دوباره همراه جشنواره',
  FESTIVAL_END: 'پایان همراه جشنواره',
  LANDING_EDIT: 'ویرایش صفحه و مجموعه',
  PUBLICATION_RESTORE: 'بازگردانی نسخهٔ منتشرشده در پیش‌نویس',
  PROMOTION_EDIT: 'ویرایش قانون تخفیف',
  DISCARD_DRAFT: 'کنارگذاری پیش‌نویس',
};

export function CampaignDetailView({
  campaign,
  canWrite,
  detailPath = `/campaigns?id=${campaign.id}`,
}: {
  campaign: CampaignDetail;
  canWrite: boolean;
  detailPath?: string;
}) {
  const router = useRouter();
  const requests = useRef(new Map<string, string>());
  const [pending, setPending] = useState<CampaignAction | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [newEnd, setNewEnd] = useState(campaign.endsTehran);
  const isFestival = campaign.kind === 'FESTIVAL';
  const isSalesOffer = campaign.managementPurpose === 'SALES';
  const isMarketing = Boolean(campaign.marketing);
  const canExtend =
    isFestival && ['APPROVED', 'SCHEDULED', 'ACTIVE', 'PAUSED'].includes(campaign.status);
  const latest = campaign.historyPage === 1 ? campaign.history[0] : undefined;
  const publicationError =
    campaign.status === 'PAUSED' && latest?.action === 'PUBLICATION_BLOCKED'
      ? campaignMessage(
          String(latest.snapshot.publicationError ?? ''),
          'شرایط انتشار را بررسی و فعالیت را دوباره زمان‌بندی کنید.',
        )
      : null;
  const actions = [...statusActions[campaign.status]];
  if (
    (isFestival || isSalesOffer || isMarketing) &&
    (campaign.status === 'APPROVED' || campaign.status === 'SCHEDULED')
  ) {
    actions.unshift('PUBLISH_NOW');
  }
  if (
    (isFestival || isMarketing) &&
    campaign.status === 'ENDED' &&
    !campaign.archivedAt &&
    !campaign.history.some(({ action }) => action === 'DISCARD_DRAFT')
  )
    actions.push('ARCHIVE');

  async function transition(action: CampaignAction, endsTehran?: string) {
    if (pending) return;
    if (
      isFestival &&
      action === 'PAUSE' &&
      !window.confirm('جشنواره و فعالیت‌های درحال اجرا یا زمان‌بندی‌شدهٔ مرتبط متوقف شوند؟')
    )
      return;
    if (
      action === 'END' &&
      !window.confirm(
        isFestival
          ? 'پایان جشنواره قطعی است. فعالیت‌های مرتبط آماده، زمان‌بندی‌شده، فعال یا متوقف هم پایان می‌یابند. ادامه می‌دهید؟'
          : 'پایان کمپین قطعی است. کمپین پایان یابد؟',
      )
    )
      return;
    if (
      action === 'ARCHIVE' &&
      !window.confirm(
        isMarketing
          ? 'کمپین بازاریابی پایان‌یافته بایگانی شود؟'
          : 'با بایگانی، لندینگ این دوره از فروشگاه خارج می‌شود. جشنواره بایگانی شود؟',
      )
    )
      return;
    const key = endsTehran ? `${action}:${endsTehran}` : action;
    const requestId = requests.current.get(key) ?? crypto.randomUUID();
    requests.current.set(key, requestId);
    setPending(action);
    setError(null);
    try {
      const response = await fetch(`/api/campaigns/${campaign.id}/transitions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action,
          expectedRevision: campaign.revision,
          requestId,
          endsTehran,
        }),
      });
      if (!response.ok) {
        setError(await campaignError(response));
        return;
      }
      router.refresh();
    } catch {
      setError('ثبت وضعیت ممکن نشد. دوباره تلاش کنید.');
    } finally {
      setPending(null);
    }
  }

  const details = [
    ['نوع', isSalesOffer ? 'پیشنهاد فروش' : campaignKindLabels[campaign.kind]],
    ...(campaign.goal ? [['هدف', campaign.goal] as const] : []),
    [
      'مالک',
      <span key="owner" className="break-all font-mono" dir="ltr">
        {campaign.ownerId}
      </span>,
    ],
    ...(isMarketing
      ? ([
          [
            'کانال بازاریابی',
            marketingChannels.find(({ value }) => value === campaign.channel)?.label ??
              campaign.channel,
          ],
          ...(campaign.message ? [['توضیحات', campaign.message] as const] : []),
        ] as const)
      : !isFestival && !isSalesOffer
        ? ([
            ['کانال', campaign.channel],
            [
              'شناسه و نام ردیابی',
              <span key="tracking" className="break-all" dir="ltr">
                {campaign.trackingId} / {campaign.trackingLabel}
              </span>,
            ],
          ] as const)
        : []),
    ['زمان آغاز به وقت تهران', <bdi key="start">{toPersianDigits(campaign.startsTehran)}</bdi>],
    ['زمان پایان به وقت تهران', <bdi key="end">{toPersianDigits(campaign.endsTehran)}</bdi>],
    ...(!isMarketing
      ? ([
          [
            'محدوده',
            campaign.allProducts
              ? 'همهٔ محصولات'
              : [...campaign.productSlugs, ...campaign.categorySlugs].join('، '),
          ],
          [
            isSalesOffer ? 'سقف بودجهٔ تخفیف' : 'سقف کل بودجه',
            formatAdminToman(campaign.budgetToman),
          ],
        ] as const)
      : []),
    ...(!isSalesOffer && !isMarketing
      ? ([
          [
            'نمایش بنر',
            campaign.bannerEnabled
              ? `فعال با اولویت ${formatAdminInteger(campaign.bannerPriority)}`
              : 'غیرفعال',
          ],
          ['مسیر بنر', campaign.ctaPath ?? '—'],
        ] as const)
      : []),
  ] as const;

  return (
    <div className="space-y-5">
      <Card
        title={campaign.name}
        description={isSalesOffer || isMarketing ? undefined : campaign.slug}
        action={
          <Badge tone={campaign.status === 'ACTIVE' ? 'success' : 'neutral'}>
            {campaign.archivedAt ? 'بایگانی‌شده' : campaignStatusLabels[campaign.status]}
          </Badge>
        }
      >
        <dl className="grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-3">
          {details.map(([label, value]) => (
            <div key={label} className="min-w-0 [overflow-wrap:anywhere]">
              <dt className="text-[var(--admin-color-muted)]">{label}</dt>
              <dd className="mt-1 font-medium">{value}</dd>
            </div>
          ))}
        </dl>
        {publicationError && (
          <div className="mt-4">
            <Alert tone="warning" title="انتشار زمان‌بندی‌شده متوقف شد">
              {publicationError}
            </Alert>
          </div>
        )}
        {campaign.status === 'PAUSED' && latest?.action === 'FESTIVAL_PAUSE' && (
          <div className="mt-4">
            <Alert tone="info" title="این فعالیت همراه جشنواره متوقف شد">
              هنگام ازسرگیری جشنواره، زمان و شرایط این فعالیت دوباره بررسی می‌شود.
            </Alert>
          </div>
        )}
        {canWrite && actions.length > 0 && (
          <div className="mt-5 space-y-3">
            {error && <Alert tone="danger">{error}</Alert>}
            {campaign.status === 'PAUSED' && (
              <p className="text-sm">
                می‌توانید با همین تنظیمات دوباره زمان‌بندی کنید یا برای اصلاح به پیش‌نویس برگردید.
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              {campaign.status === 'DRAFT' && !isMarketing && (
                <ButtonLink href={`${detailPath}&edit=1`} variant="outline">
                  ویرایش
                </ButtonLink>
              )}
              {actions.map((action) => (
                <Button
                  key={action}
                  variant={action === 'END' ? 'danger' : 'secondary'}
                  loading={pending === action}
                  disabled={
                    pending !== null ||
                    (campaign.budget.blockers.length > 0 &&
                      (action === 'APPROVE' ||
                        action === 'SCHEDULE' ||
                        action === 'RESUME' ||
                        action === 'PUBLISH_NOW'))
                  }
                  onClick={() => void transition(action)}
                >
                  {action === 'ARCHIVE' && isMarketing
                    ? 'بایگانی کمپین بازاریابی'
                    : campaignActionLabels[action]}
                </Button>
              ))}
            </div>
            {canExtend && (
              <details className="rounded-md border border-[var(--admin-color-border)] p-3">
                <summary className="cursor-pointer font-semibold">تمدید زمان جشنواره</summary>
                <form
                  className="mt-3 max-w-md space-y-3"
                  onSubmit={(event) => {
                    event.preventDefault();
                    void transition('EXTEND', newEnd);
                  }}
                >
                  <DualCalendarPicker
                    label="زمان پایان جدید به وقت تهران"
                    value={newEnd}
                    onChange={setNewEnd}
                    required
                  />
                  <p className="text-sm text-[var(--admin-color-muted)]">
                    زمان پایان هر فعالیت مرتبط بر اساس تنظیمات همان فعالیت محاسبه می‌شود.
                  </p>
                  <Button
                    type="submit"
                    disabled={!newEnd || newEnd === campaign.endsTehran || pending !== null}
                    loading={pending === 'EXTEND'}
                  >
                    ثبت تمدید
                  </Button>
                </form>
              </details>
            )}
          </div>
        )}
      </Card>

      {!isSalesOffer && !isMarketing && (
        <Card title="پیش‌نمایش بنر ذخیره‌شده">
          <CampaignPreview
            name={campaign.name}
            message={campaign.message}
            ctaLabel={campaign.ctaLabel}
            media={campaign.media}
          />
        </Card>
      )}

      <Card title="تاریخچهٔ نسخه‌ها">
        <ul className="divide-y divide-[var(--admin-color-border)] text-sm">
          {campaign.history.map(({ version, action, actorUserId, snapshot, recordedAt }) => (
            <li key={version} className="py-2">
              <details>
                <summary className="cursor-pointer font-medium">
                  نسخهٔ {formatAdminInteger(version)} · {historyLabels[action] ?? action} ·{' '}
                  {formatAdminDateTime(recordedAt)}
                </summary>
                <p className="my-2 text-xs">
                  اعمال‌کننده{' '}
                  {actorUserId ? <bdi className="font-mono">{actorUserId}</bdi> : 'زمان‌بند خودکار'}
                </p>
                <pre
                  dir="ltr"
                  className="max-h-64 overflow-auto rounded bg-[var(--admin-color-surface-subtle)] p-3 text-xs"
                >
                  {JSON.stringify(snapshot, null, 2)}
                </pre>
              </details>
            </li>
          ))}
        </ul>
        {campaign.historyPage > 1 || campaign.hasMoreHistory ? (
          <nav aria-label="صفحات تاریخچه" className="mt-4 flex flex-wrap gap-2">
            {campaign.historyPage > 1 && (
              <ButtonLink
                href={`${detailPath}&history=${campaign.historyPage - 1}`}
                variant="outline"
                size="sm"
              >
                نسخه‌های جدیدتر
              </ButtonLink>
            )}
            {campaign.hasMoreHistory && campaign.historyPage < 10_000 && (
              <ButtonLink
                href={`${detailPath}&history=${campaign.historyPage + 1}`}
                variant="outline"
                size="sm"
              >
                نسخه‌های قدیمی‌تر
              </ButtonLink>
            )}
          </nav>
        ) : null}
      </Card>
    </div>
  );
}
