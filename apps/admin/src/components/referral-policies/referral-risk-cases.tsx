import type { ReactNode } from 'react';
import { ReferralRiskReviewForm } from '@/components/referral-policies/referral-risk-review-form';
import { Alert } from '@/components/ui/alert';
import { Badge, type BadgeTone } from '@/components/ui/badge';
import { ButtonLink } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { TableScrollRegion } from '@/components/ui/data-table';
import { formatAdminDateTime, formatAdminInteger } from '@/lib/presentation/formatters';
import {
  actionLabels,
  confidenceLabels,
  riskLabels,
  similarityRiskSignals,
  type RiskCase,
  type RiskCode,
} from '@/lib/reward-policies/referral-risk';

type Evidence = NonNullable<RiskCase['evidence']>[number];

const actionTones = {
  ALLOW: 'success',
  REVIEW: 'info',
  HOLD: 'warning',
  REJECT: 'danger',
} satisfies Record<RiskCase['action'], BadgeTone>;

function ActionBadge({ action }: Readonly<{ action: RiskCase['action'] }>) {
  return <Badge tone={actionTones[action]}>{actionLabels[action]}</Badge>;
}

export function CaseReference({ id }: Readonly<{ id: string }>) {
  return (
    <bdi className="font-semibold" title={id}>
      {id.slice(0, 8).toUpperCase()}
    </bdi>
  );
}

function DueDate({ row }: Readonly<{ row: RiskCase }>) {
  if (!row.dueAt) return <span className="text-[var(--admin-color-muted)]">—</span>;
  return (
    <span className={row.overdue ? 'font-semibold text-[var(--admin-color-danger)]' : undefined}>
      <time dateTime={row.dueAt}>{formatAdminDateTime(row.dueAt)}</time>
      {row.overdue && <span className="block text-xs">مهلت گذشته</span>}
    </span>
  );
}

function evidenceValue(code: RiskCode, value: number) {
  if (code === 'SELF_REFERRAL') return value ? 'بله' : 'خیر';
  const formatted = formatAdminInteger(value);
  if (similarityRiskSignals.has(code)) return `${formatted}٪`;
  return code === 'FAST_PAYMENT' ? `${formatted} ثانیه` : formatted;
}

export function ReferralRiskQueueTable({
  rows,
  selectedId,
  caseHref,
}: Readonly<{
  rows: readonly RiskCase[];
  selectedId: string | null;
  caseHref: (id: string) => string;
}>) {
  return (
    <TableScrollRegion
      label="جدول صف پرونده‌های معرفی"
      className="relative max-h-[min(70vh,42rem)] rounded-lg"
    >
      <table className="w-full min-w-[33rem] border-collapse text-sm">
        <thead className="sticky top-0 bg-[var(--admin-color-surface-subtle)] text-xs text-[var(--admin-color-muted)]">
          <tr>
            {['پرونده', 'مهم‌ترین سیگنال', 'امتیاز', 'وضعیت پاداش', 'مهلت بررسی', 'جزئیات'].map(
              (label) => (
                <th key={label} scope="col" className="px-2.5 py-3 text-start font-bold">
                  {label}
                </th>
              ),
            )}
          </tr>
        </thead>
        <tbody className="divide-y divide-[var(--admin-color-border)]">
          {rows.map((row) => {
            const signal = row.evidence?.reduce<Evidence | undefined>(
              (top, entry) => (!top || entry.weight > top.weight ? entry : top),
              undefined,
            );
            const selected = selectedId === row.attributionId;
            return (
              <tr
                key={row.attributionId}
                className={selected ? 'bg-[var(--admin-color-primary-soft)]' : undefined}
              >
                <th scope="row" className="px-2.5 py-3.5 text-start">
                  <CaseReference id={row.attributionId} />
                </th>
                <td className="px-2.5 py-3.5">
                  {signal
                    ? riskLabels[signal.code]
                    : row.evidence === null
                      ? 'پایان نگهداری شواهد'
                      : 'بدون سیگنال'}
                </td>
                <td className="px-2.5 py-3.5 font-bold tabular-nums">
                  {formatAdminInteger(row.score)}
                </td>
                <td className="px-2.5 py-3.5">
                  <ActionBadge action={row.action} />
                </td>
                <td className="px-2.5 py-3.5 text-xs leading-5">
                  <DueDate row={row} />
                </td>
                <td className="px-2.5 py-3.5">
                  <ButtonLink
                    href={caseHref(row.attributionId)}
                    aria-label={`مشاهدهٔ پرونده ${row.attributionId.slice(0, 8).toUpperCase()}`}
                    aria-current={selected ? 'true' : undefined}
                    size="sm"
                    variant="outline"
                  >
                    مشاهده
                  </ButtonLink>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </TableScrollRegion>
  );
}

export function ReferralRiskCaseDetail({
  detail,
  canWrite,
  canReadOrders,
  policyHref,
  preserveCaseHref,
}: Readonly<{
  detail: RiskCase;
  canWrite: boolean;
  canReadOrders: boolean;
  policyHref: string;
  preserveCaseHref?: string;
}>) {
  const pending = detail.action === 'HOLD' || detail.action === 'REVIEW';
  const meta: [string, ReactNode][] = [
    ['نتیجهٔ خودکار', actionLabels[detail.autoAction]],
    ['تصمیم فعلی', <ActionBadge key="action" action={detail.action} />],
    [
      'امتیاز و اطمینان',
      `${formatAdminInteger(detail.score)} · ${confidenceLabels[detail.confidence]}`,
    ],
    ['مهلت بررسی', <DueDate key="due" row={detail} />],
    [
      'نسخهٔ سیاست',
      detail.policyVersion === null ? 'پیش‌فرض' : formatAdminInteger(detail.policyVersion),
    ],
    ['زمان ارزیابی', formatAdminDateTime(detail.assessedAt)],
  ];
  return (
    <Card
      id="risk-case"
      className="min-w-0 scroll-mt-20"
      title={
        <>
          پروندهٔ <CaseReference id={detail.attributionId} />
        </>
      }
    >
      <div className="space-y-6">
        <dl className="grid gap-x-4 gap-y-3 sm:grid-cols-2">
          {meta.map(([label, value]) => (
            <div key={label} className="min-w-0 border-b border-[var(--admin-color-border)] pb-2">
              <dt className="text-xs text-[var(--admin-color-muted)]">{label}</dt>
              <dd className="mt-1 text-sm font-semibold">{value}</dd>
            </div>
          ))}
        </dl>
        {pending && <Alert tone="warning">پاداش در انتظار بررسی است. خرید مشتری ادامه دارد.</Alert>}
        <section aria-label="شواهد ارزیابی" className="space-y-3">
          <h3 className="text-sm font-bold">شواهد ارزیابی</h3>
          {detail.evidence === null ? (
            <p className="text-sm text-[var(--admin-color-muted)]">
              مهلت نگهداری شواهد پایان یافته است.
            </p>
          ) : detail.evidence.length === 0 ? (
            <p className="text-sm text-[var(--admin-color-muted)]">سیگنال منطبقی ثبت نشده است.</p>
          ) : (
            <table className="w-full border-collapse text-sm">
              <thead className="bg-[var(--admin-color-surface-subtle)] text-xs text-[var(--admin-color-muted)]">
                <tr>
                  {['سیگنال', 'مقدار', 'وزن'].map((label) => (
                    <th key={label} scope="col" className="px-2 py-2.5 text-start">
                      {label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--admin-color-border)]">
                {detail.evidence.map(({ code, value, weight }) => (
                  <tr key={code}>
                    <th scope="row" className="px-2 py-2.5 text-start font-normal">
                      {riskLabels[code]}
                    </th>
                    <td className="px-2 py-2.5 tabular-nums">{evidenceValue(code, value)}</td>
                    <td className="px-2 py-2.5 tabular-nums">{formatAdminInteger(weight)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <p className="text-xs leading-6 text-[var(--admin-color-muted)]">
            شبکه یا نشانی مشترک ممکن است مربوط به اعضای یک خانواده باشد. برای رد پاداش، شواهد دیگری
            لازم است.
          </p>
          <p className="text-xs text-[var(--admin-color-muted)]">
            پایان نگهداری شواهد · {formatAdminDateTime(detail.expiresAt)}
          </p>
          <div className="flex flex-wrap gap-2">
            {canReadOrders && (
              <ButtonLink href={`/orders?orderId=${detail.orderId}`} size="sm" variant="outline">
                مشاهدهٔ سفارش
              </ButtonLink>
            )}
            <ButtonLink href={policyHref} size="sm" variant="outline">
              پیش‌نمایش سیاست با این پرونده
            </ButtonLink>
          </div>
        </section>
        {canWrite && (
          <div className="border-t border-[var(--admin-color-border)] pt-4">
            <ReferralRiskReviewForm
              key={`${detail.attributionId}:${detail.revision}`}
              caseId={detail.attributionId}
              revision={detail.revision}
              preserveCaseHref={preserveCaseHref}
            />
          </div>
        )}
        <section
          aria-label="تاریخچهٔ تصمیم‌ها"
          className="space-y-3 border-t border-[var(--admin-color-border)] pt-4 text-sm"
        >
          <h3 className="font-bold">تاریخچهٔ تصمیم‌ها</h3>
          {detail.reviews.length === 0 ? (
            <p className="text-[var(--admin-color-muted)]">تصمیم دستی ثبت نشده است.</p>
          ) : (
            <ol className="divide-y divide-[var(--admin-color-border)]">
              {detail.reviews.map((row) => (
                <li key={row.revision} className="space-y-1 py-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <ActionBadge action={row.action} />
                    <time
                      dateTime={row.recordedAt}
                      className="text-xs text-[var(--admin-color-muted)]"
                    >
                      {formatAdminDateTime(row.recordedAt)}
                    </time>
                  </div>
                  <p className="[overflow-wrap:anywhere]">{row.reason}</p>
                  <p className="text-xs text-[var(--admin-color-muted)]">
                    وضعیت قبلی {actionLabels[row.fromAction]} · شناسهٔ بررسی‌کننده{' '}
                    <CaseReference id={row.actorUserId} />
                  </p>
                </li>
              ))}
            </ol>
          )}
        </section>
      </div>
    </Card>
  );
}
