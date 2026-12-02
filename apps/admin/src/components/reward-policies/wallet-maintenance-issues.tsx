import { Badge, type BadgeTone } from '@/components/ui/badge';
import { ButtonLink } from '@/components/ui/button';
import type { DataTableColumn } from '@/components/ui/data-table';
import { ResponsiveDataView } from '@/components/ui/responsive-data-view';
import { formatAdminDateTime } from '@/lib/presentation/formatters';
import {
  walletIssueLabels,
  type WalletMaintenanceReport,
} from '@/lib/reward-policies/wallet-maintenance';

type Issue = WalletMaintenanceReport['issues'][number];
const issueGuidance = {
  LEDGER_MISMATCH: { tone: 'danger', action: 'مانده و گردش بسته را در کیف پول مشتری تطبیق بده.' },
  RESERVATION_MISMATCH: {
    tone: 'danger',
    action: 'مبلغ رزرو را در کیف پول مشتری با مبلغ همان سفارش مقایسه کن.',
  },
  SETTLEMENT_MISMATCH: {
    tone: 'danger',
    action: 'وضعیت پرداخت قطعی و ثبت تسویهٔ رزرو را بررسی کن.',
  },
  RECEIPT_PENDING: { tone: 'info', action: 'وضعیت رسید کارت‌به‌کارت را در جزئیات سفارش بررسی کن.' },
  PAYMENT_UNCERTAIN: {
    tone: 'warning',
    action: 'نتیجهٔ پرداخت و آخرین وضعیت استعلام درگاه را بررسی کن.',
  },
  RESERVATION_OVERDUE: { tone: 'warning', action: 'وضعیت سفارش و علت باز ماندن رزرو را بررسی کن.' },
} satisfies Record<Issue['code'], { tone: BadgeTone; action: string }>;

function IssueDescription({ issue }: Readonly<{ issue: Issue }>) {
  const { tone, action } = issueGuidance[issue.code];
  return (
    <div className="space-y-1.5 text-sm">
      <p className="font-semibold">{walletIssueLabels[issue.code]}</p>
      {!issue.resolvedAt && (
        <p className="text-xs leading-5 text-[var(--admin-color-muted)]">{action}</p>
      )}
      <Badge tone={issue.resolvedAt ? 'success' : tone}>
        {issue.resolvedAt ? 'تعیین‌تکلیف‌شده' : 'باز'}
      </Badge>
    </div>
  );
}

function IssueDates({ issue }: Readonly<{ issue: Issue }>) {
  return (
    <dl className="space-y-1.5 text-xs leading-5">
      <div>
        <dt className="text-[var(--admin-color-muted)]">شناسایی</dt>
        <dd>{formatAdminDateTime(issue.detectedAt)}</dd>
      </div>
      {issue.resolvedAt && (
        <div>
          <dt className="text-[var(--admin-color-muted)]">تعیین تکلیف</dt>
          <dd>{formatAdminDateTime(issue.resolvedAt)}</dd>
        </div>
      )}
    </dl>
  );
}

function IssueLinks({ issue, canReadOrders }: Readonly<{ issue: Issue; canReadOrders: boolean }>) {
  return (
    <div className="space-y-2">
      <p className="text-xs leading-5 text-[var(--admin-color-muted)]">
        {issue.subject === 'LOT' ? 'شناسهٔ بسته' : 'شناسهٔ رزرو'}{' '}
        <bdi className="break-all">{issue.subjectId}</bdi>
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <ButtonLink
          href={`/reward-policies/wallet-operations?userId=${encodeURIComponent(issue.userId)}`}
          size="sm"
          variant="outline"
        >
          کیف پول مشتری
        </ButtonLink>
        {canReadOrders ? (
          <ButtonLink
            href={`/orders?orderId=${encodeURIComponent(issue.orderId)}`}
            size="sm"
            variant="outline"
          >
            <span>سفارش {issue.orderNumber && <bdi>{issue.orderNumber}</bdi>}</span>
          </ButtonLink>
        ) : (
          <span className="text-xs">
            سفارش <bdi className="break-all">{issue.orderNumber ?? issue.orderId}</bdi>
          </span>
        )}
      </div>
    </div>
  );
}

export function WalletMaintenanceIssues({
  rows,
  canReadOrders,
  status,
  enabled,
  page,
}: Readonly<{
  rows: readonly Issue[];
  canReadOrders: boolean;
  status: 'open' | 'resolved';
  enabled: boolean;
  page: number;
}>) {
  const columns: DataTableColumn<Issue>[] = [
    {
      id: 'issue',
      header: 'موضوع پرونده',
      cell: (issue) => <IssueDescription issue={issue} />,
      className: 'w-2/5',
    },
    {
      id: 'dates',
      header: 'زمان بررسی',
      cell: (issue) => <IssueDates issue={issue} />,
      className: 'w-1/5',
    },
    {
      id: 'links',
      header: 'جزئیات و مسیر پیگیری',
      cell: (issue) => <IssueLinks issue={issue} canReadOrders={canReadOrders} />,
    },
  ];
  const emptyTitle =
    page > 1
      ? 'در این صفحه موردی ثبت نشده است'
      : status === 'resolved'
        ? 'پروندهٔ تعیین‌تکلیف‌شده‌ای ثبت نشده است'
        : 'پروندهٔ بازی در گزارش ثبت نشده است';

  return (
    <ResponsiveDataView
      caption="پرونده‌های تطبیق کیف پول"
      mobileLabel="کارت‌های پرونده‌های تطبیق کیف پول"
      columns={columns}
      rows={rows}
      getRowKey={(issue) => `${issue.subject}:${issue.subjectId}`}
      emptyTitle={emptyTitle}
      emptyDescription={
        status === 'open' && !enabled
          ? 'با توقف بررسی خودکار، فهرست فقط پرونده‌هایی را نشان می‌دهد که قبلاً ثبت شده‌اند.'
          : undefined
      }
      renderMobileCard={(issue) => (
        <article className="space-y-3 rounded-xl border border-[var(--admin-color-border)] bg-[var(--admin-color-surface)] p-3">
          <IssueDescription issue={issue} />
          <IssueDates issue={issue} />
          <IssueLinks issue={issue} canReadOrders={canReadOrders} />
        </article>
      )}
    />
  );
}
