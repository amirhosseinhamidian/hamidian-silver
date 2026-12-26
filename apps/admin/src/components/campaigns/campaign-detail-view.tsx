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
import { campaignDetailView, campaignsPath } from '@/lib/campaigns/campaign-routes';
import {
  formatAdminDateTime,
  formatAdminInteger,
  formatAdminToman,
  toPersianDigits,
} from '@/lib/presentation/formatters';

import { CampaignPreview } from './campaign-preview';
import {
  CampaignPublicationGate,
  CopyCampaignDraft,
  LiveCampaignEdit,
} from './campaign-version-actions';
import { CampaignDraftDiscard } from './marketing-draft-discard';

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
  SALES_PAGE_EDIT: 'ویرایش صفحهٔ عمومی پیشنهاد',
  PUBLICATION_RESTORE: 'بازگردانی نسخهٔ منتشرشده در پیش‌نویس',
  PROMOTION_EDIT: 'ویرایش قانون تخفیف',
  DISCARD_DRAFT: 'کنارگذاری پیش‌نویس',
  COPY_DRAFT: 'تکثیر به پیش‌نویس',
  LIVE_EDIT: 'انتشار تغییرات فعالیت فعال',
  EDIT_RELATIONSHIPS: 'ویرایش ارتباط فعالیت‌ها',
  FESTIVAL_EDIT: 'ویرایش طراحی جشنواره',
  FESTIVAL_RESTORE: 'بازگردانی طراحی جشنواره',
};

export function CampaignDetailView({
  campaign,
  canWrite,
  listQuery,
  detailPath = campaignsPath(campaignDetailView(campaign), { id: campaign.id }),
  showPublicationActions = true,
  publicationManaged = false,
}: {
  campaign: CampaignDetail;
  canWrite: boolean;
  listQuery?: Record<string, string>;
  detailPath?: string;
  showPublicationActions?: boolean;
  publicationManaged?: boolean;
}) {
  const router = useRouter();
  const requests = useRef(new Map<string, string>());
  const [pending, setPending] = useState<CampaignAction | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [newEnd, setNewEnd] = useState(campaign.endsTehran);
  const isFestival = campaign.kind === 'FESTIVAL';
  const isSalesOffer = campaign.managementPurpose === 'SALES';
  const isMarketing = Boolean(campaign.marketing);
  const dedicated = isFestival || isSalesOffer || isMarketing;
  const copyView = isFestival ? 'festivals' : isSalesOffer ? 'sales' : null;
  const discarded = campaign.history.some(({ action }) => action === 'DISCARD_DRAFT');
  const gateAction = {
    DRAFT: 'APPROVE',
    APPROVED: 'SCHEDULE',
    SCHEDULED: 'PUBLISH_NOW',
    PAUSED: 'RESUME',
  } as const;
  const publicationAction =
    campaign.status === 'ACTIVE' || campaign.status === 'ENDED'
      ? null
      : gateAction[campaign.status];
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
  const actions = statusActions[campaign.status].filter(
    (action) => !publicationManaged || !['APPROVE', 'SCHEDULE', 'RESUME'].includes(action),
  );
  if (
    !publicationManaged &&
    (isFestival || isSalesOffer || isMarketing) &&
    (campaign.status === 'APPROVED' || campaign.status === 'SCHEDULED')
  ) {
    actions.unshift('PUBLISH_NOW');
  }
  if (dedicated && campaign.status === 'ENDED' && !campaign.archivedAt && !discarded)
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
          : isSalesOffer
            ? 'پیشنهاد فروش پایان‌یافته بایگانی شود؟'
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
        id="campaign-actions"
        className="scroll-mt-20"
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
        {showPublicationActions && canWrite && actions.length > 0 && (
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
                    : action === 'ARCHIVE' && isSalesOffer
                      ? 'بایگانی پیشنهاد فروش'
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
        {canWrite && dedicated && (
          <div className="mt-4 flex flex-wrap items-start gap-2">
            {campaign.status === 'ACTIVE' && (
              <div id="campaign-live-edit" className="scroll-mt-20">
                <LiveCampaignEdit campaign={campaign} />
              </div>
            )}
            {copyView && !discarded && (
              <CopyCampaignDraft campaign={campaign} view={copyView} listQuery={listQuery} />
            )}
            {copyView && campaign.mayDiscardDraft && (
              <CampaignDraftDiscard
                id={campaign.id}
                revision={campaign.revision}
                listPath={campaignsPath(copyView, listQuery)}
              />
            )}
          </div>
        )}
        {showPublicationActions && !publicationManaged && publicationAction && (
          <div className="mt-4">
            <CampaignPublicationGate
              key={`${campaign.revision}:${publicationAction}`}
              id={campaign.id}
              action={publicationAction}
            />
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

      <Card title="تاریخچهٔ نسخه‌ها" id="campaign-history" className="scroll-mt-20">
        {campaign.history.length === 0 && (
          <p className="text-sm">نسخه‌ای برای نمایش در این صفحه وجود ندارد.</p>
        )}
        <ul className="divide-y divide-[var(--admin-color-border)] text-sm">
          {campaign.history.map(
            ({ version, action, actorUserId, actorName, snapshot, recordedAt, displayChanges }) => (
              <li key={version} className="py-2">
                <details>
                  <summary className="cursor-pointer font-medium">
                    نسخهٔ {formatAdminInteger(version)} ·{' '}
                    {Object.hasOwn(historyLabels, action)
                      ? historyLabels[action]
                      : 'به‌روزرسانی فعالیت'}{' '}
                    · {formatAdminDateTime(recordedAt)}
                  </summary>
                  <p className="my-2 text-xs">
                    اعمال‌کننده {actorName || (actorUserId ? 'کاربر پنل' : 'زمان‌بند خودکار')}
                  </p>
                  {typeof snapshot.reason === 'string' && (
                    <p className="my-2 text-sm">دلیل {snapshot.reason}</p>
                  )}
                  {Boolean(displayChanges?.length) && (
                    <dl className="mt-3 space-y-2">
                      {displayChanges?.map(({ label, before, after }) => (
                        <div
                          key={label}
                          className="rounded border border-[var(--admin-color-border)] p-2 [overflow-wrap:anywhere]"
                        >
                          <dt className="font-semibold">{label}</dt>
                          <dd className="mt-1 grid gap-2 sm:grid-cols-2">
                            <span>
                              <span className="font-medium">قبل </span>
                              {before}
                            </span>
                            <span>
                              <span className="font-medium">بعد </span>
                              {after}
                            </span>
                          </dd>
                        </div>
                      ))}
                    </dl>
                  )}
                </details>
              </li>
            ),
          )}
        </ul>
        {campaign.historyPage > 1 || campaign.hasMoreHistory ? (
          <nav aria-label="صفحات تاریخچه" className="mt-4 flex flex-wrap gap-2">
            {campaign.historyPage > 1 && (
              <ButtonLink
                href={`${detailPath}&history=${campaign.historyPage - 1}#campaign-history`}
                variant="outline"
                size="sm"
              >
                نسخه‌های جدیدتر
              </ButtonLink>
            )}
            {campaign.hasMoreHistory && campaign.historyPage < 10_000 && (
              <ButtonLink
                href={`${detailPath}&history=${campaign.historyPage + 1}#campaign-history`}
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
