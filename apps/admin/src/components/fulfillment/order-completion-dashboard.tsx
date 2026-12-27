'use client';

import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';
import { OrderItemThumbnail } from '@/components/orders/order-item-thumbnail';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { BottomSheet, BottomSheetContent } from '@/components/ui/bottom-sheet';
import { Button, ButtonLink } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/form-control';
import { Select } from '@/components/ui/select';
import {
  completionPath,
  completionStates,
  completionViews,
  type CompletionQueue,
  type CompletionRow,
} from '@/lib/fulfillment/order-completion-model';
import type { WorkflowPermissions } from '@/lib/fulfillment/order-workflow-model';
import { formatPlanningDay } from '@/lib/orders/order-planning-model';
import { orderCardCustomer, orderChannelLabels } from '@/lib/orders/orders-model';
import { formatAdminDateTime, formatAdminInteger } from '@/lib/presentation/formatters';
import type { AdminShippingCarrier } from '@/lib/shipping/shipping-pricing-model';
import { OrderCompletionActionForm, type CompletionAction } from './order-completion-action-form';
import { OrderWorkflowDialog } from './order-workflow-dialog';

const eventLabels: Record<string, string> = {
  ORDER_SUPPLIED: 'تأمین کامل',
  ORDER_SUPPLY_ISSUE: 'اختلال تأمین',
};
const closedStatuses: Record<string, string> = {
  SHIPPED: 'ارسال‌شده',
  DELIVERED: 'تحویل‌شده',
  CANCELLED: 'لغوشده',
  EXPIRED: 'منقضی‌شده',
};
const dispatchLabels: Partial<Record<CompletionRow['dispatch'], string>> = {
  manual: 'آماده ثبت ارسال',
  ready: 'آماده ثبت ارسال',
  existing: 'مرسوله ثبت‌شده',
  plating: 'نیازمند بررسی آبکاری',
};
const visibleItemCount = 2;

export function OrderCompletionDashboard({
  data,
  query,
  carriers,
  permissions,
}: {
  data: CompletionQueue;
  query: string;
  carriers: readonly AdminShippingCarrier[];
  permissions: WorkflowPermissions;
}) {
  const router = useRouter();
  const canSupply = permissions.canUpdateStatus;
  const canDispatch = canSupply && permissions.canCreateShipment;
  const [selection, setSelection] = useState<string[]>([]);
  const [action, setAction] = useState<CompletionAction | null>(null);
  const [notice, setNotice] = useState('');
  const focusReturn = useRef<HTMLButtonElement | null>(null);
  const workflowTrigger = useRef<HTMLButtonElement | null>(null);
  const queueRegion = useRef<HTMLElement | null>(null);
  const [workflowOrder, setWorkflowOrder] = useState<string | null>(null);
  const params = new URLSearchParams(query);
  const state = params.get('state') ?? 'active';
  const view = params.get('view') ?? 'supply';
  const orderId = params.get('orderId');
  const historical = state === 'history';
  const pages = Math.max(1, Math.ceil(data.total / data.pageSize));

  const isSelectable = (row: CompletionRow) =>
    !historical &&
    !row.suppliedAt &&
    canSupply &&
    (row.funding === 'settled' || (row.funding === 'deposit' && permissions.canApproveDeposit));
  const selectable = data.orders.filter(isSelectable);
  const selected = selectable.filter(({ orderId }) => selection.includes(orderId));

  function href(values: Record<string, string | null>) {
    const next = new URLSearchParams(query);
    next.delete('page');
    for (const [key, value] of Object.entries(values)) {
      if (value === null) next.delete(key);
      else next.set(key, value);
    }
    return completionPath + '?' + next.toString();
  }

  function open(next: CompletionAction, source: HTMLButtonElement) {
    focusReturn.current = source;
    setNotice('');
    setAction(next);
  }

  return (
    <div className="space-y-5">
      <section aria-label="خلاصه تأمین و ارسال" className="grid grid-cols-2 gap-2 md:grid-cols-4">
        {[
          {
            label: 'تأمین امروز',
            count: data.stats.supplyToday,
            href: href({ view: 'supply', state: 'today' }),
          },
          {
            label: 'عقب‌افتاده',
            count: data.stats.late,
            href: href({ view: 'all', state: 'late' }),
          },
          { label: 'فوری', count: data.stats.urgent, href: href({ view: 'all', state: 'urgent' }) },
          {
            label: 'آماده ارسال',
            count: data.stats.ready,
            href: href({ view: 'dispatch', state: 'ready' }),
          },
        ].map((card) => (
          <ButtonLink
            key={card.label}
            href={card.href}
            variant="outline"
            className="!justify-start !py-3"
          >
            <span className="grid gap-0.5 text-start">
              <span className="text-xs text-[var(--admin-color-muted)]">{card.label}</span>
              <span className="text-lg font-black">{formatAdminInteger(card.count)}</span>
            </span>
          </ButtonLink>
        ))}
      </section>
      <nav aria-label="نماهای تکمیل سفارش" className="flex flex-wrap items-center gap-2">
        {completionViews.map(([value, label]) => (
          <ButtonLink
            key={value}
            href={href({
              view: value,
              state: historical || (state === 'ready' && value === 'supply') ? 'active' : state,
            })}
            variant={view === value && !historical ? 'secondary' : 'ghost'}
            aria-current={view === value && !historical ? 'page' : undefined}
          >
            {label}
          </ButtonLink>
        ))}
        <ButtonLink
          href={href({ state: 'history', view: 'all' })}
          variant={historical ? 'secondary' : 'ghost'}
          aria-current={historical ? 'page' : undefined}
        >
          تاریخچه
        </ButtonLink>
      </nav>
      <form
        action={completionPath}
        className="grid items-end gap-3 rounded-xl border border-[var(--admin-color-border)] bg-[var(--admin-color-surface)] p-3 sm:grid-cols-2 xl:grid-cols-[2fr_1fr_1fr_1fr_auto]"
      >
        <input type="hidden" name="view" value={view} />
        {orderId && <input type="hidden" name="orderId" value={orderId} />}
        <label className="grid gap-1.5 text-sm font-semibold">
          جست‌وجوی سفارش
          <Input
            name="q"
            defaultValue={params.get('q') ?? ''}
            maxLength={120}
            placeholder="شماره سفارش یا نام مشتری"
          />
        </label>
        <div className="grid gap-1.5 text-sm font-semibold">
          <label htmlFor="completion-state">موعد و اولویت</label>
          <Select
            id="completion-state"
            name="state"
            defaultValue={state}
            options={completionStates.map(([value, label]) => ({ value, label }))}
          />
        </div>
        <div className="grid gap-1.5 text-sm font-semibold">
          <label htmlFor="completion-channel">کانال</label>
          <Select
            id="completion-channel"
            name="channel"
            defaultValue={params.get('channel') ?? ''}
            options={[
              { value: '', label: 'همه کانال‌ها' },
              { value: 'SOCIAL', label: 'همه کانال‌های سوشال' },
              ...Object.entries(orderChannelLabels).map(([value, label]) => ({ value, label })),
            ]}
          />
        </div>
        <div className="grid gap-1.5 text-sm font-semibold">
          <label htmlFor="completion-owner">مسئول</label>
          <Select
            id="completion-owner"
            name="owner"
            defaultValue={params.get('owner') ?? ''}
            options={[
              { value: '', label: 'همه مسئولان' },
              ...data.staff.map(({ id, label }) => ({ value: id, label })),
            ]}
          />
        </div>
        <Button type="submit" variant="outline">
          اعمال فیلتر
        </Button>
      </form>
      {notice && <Alert tone="success">{notice}</Alert>}
      <section ref={queueRegion} tabIndex={-1} aria-label="صف سفارش‌ها" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-[var(--admin-color-muted)]">
          <p>
            {formatAdminInteger(data.total)} سفارش · امروز {formatPlanningDay(data.today)}
          </p>
          {orderId && (
            <ButtonLink href={href({ orderId: null })} variant="outline" size="sm">
              نمایش همه سفارش‌ها
            </ButtonLink>
          )}
        </div>
        {selectable.length > 1 && (
          <div className="flex flex-wrap items-center gap-3 rounded-xl border border-[var(--admin-color-border)] p-3">
            <Checkbox
              label={'انتخاب سفارش‌های مجاز (' + formatAdminInteger(selected.length) + ')'}
              checked={selected.length === selectable.length}
              onChange={(event) =>
                setSelection(event.target.checked ? selectable.map(({ orderId }) => orderId) : [])
              }
            />
            {selected.length > 0 && (
              <Button
                size="sm"
                onClick={(event) => open({ kind: 'supply', rows: selected }, event.currentTarget)}
              >
                تأیید تأمین گروهی
              </Button>
            )}
          </div>
        )}
        {!data.orders.length && <Alert>سفارشی برای فیلترهای انتخاب‌شده وجود ندارد.</Alert>}
        <ul className="space-y-2">
          {data.orders.map((row) => (
            <li
              key={row.orderId}
              className="grid min-w-0 items-start gap-3 rounded-xl border border-[var(--admin-color-border)] bg-[var(--admin-color-surface)] p-3 sm:grid-cols-2 sm:p-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)] xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.15fr)]"
            >
              <CompletionCustomer row={row} />
              <div className="flex min-w-0 items-start gap-2 lg:col-start-1 lg:row-start-1">
                {selectable.length > 1 && isSelectable(row) && (
                  <label className="grid size-8 shrink-0 cursor-pointer place-items-center rounded-md bg-[var(--admin-color-surface-subtle)]">
                    <input
                      type="checkbox"
                      aria-label={'انتخاب سفارش ' + row.orderNumber}
                      className="size-4 accent-[var(--admin-color-primary)]"
                      checked={selection.includes(row.orderId)}
                      onChange={(event) =>
                        setSelection(
                          event.target.checked
                            ? [...selection, row.orderId]
                            : selection.filter((id) => id !== row.orderId),
                        )
                      }
                    />
                  </label>
                )}
                <CompletionItems items={row.items} />
              </div>
              <div className="min-w-0 space-y-1 text-sm wrap-anywhere">
                <CompletionStatus row={row} historical={historical} />
                <p>
                  {row.suppliedAt ? 'موعد ارسال' : 'موعد تأمین'} {formatPlanningDay(row.dueDay)}
                </p>
                {row.ownerId && (
                  <p className="text-xs text-[var(--admin-color-muted)]">
                    مسئول {data.staff.find(({ id }) => id === row.ownerId)?.label ?? 'نامشخص'}
                  </p>
                )}
                {row.suppliedAt && (
                  <p className="text-xs text-[var(--admin-color-muted)]">
                    تأمین {formatAdminDateTime(row.suppliedAt)}
                    {row.suppliedBy && ' · ' + row.suppliedBy}
                  </p>
                )}
                {row.shippedAt && (
                  <p className="text-xs text-[var(--admin-color-muted)]">
                    ارسال {formatAdminDateTime(row.shippedAt)}
                    {row.carrierName && ' · ' + row.carrierName}
                  </p>
                )}
                {row.issueReason && (
                  <p className="break-words text-xs text-[var(--admin-color-warning)]">
                    {row.issueReason} · پیگیری {formatPlanningDay(row.followUpDay)}
                  </p>
                )}
              </div>
              <div className="flex min-w-0 flex-wrap gap-1.5 sm:justify-end lg:col-span-3 xl:col-span-1">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={(event) => {
                    workflowTrigger.current = event.currentTarget;
                    setWorkflowOrder(row.orderId);
                  }}
                >
                  مدیریت سفارش
                </Button>
                {isSelectable(row) && (
                  <>
                    <Button
                      size="sm"
                      onClick={(event) =>
                        open({ kind: 'supply', rows: [row] }, event.currentTarget)
                      }
                    >
                      تأمین شد
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={(event) => open({ kind: 'issue', row }, event.currentTarget)}
                    >
                      {row.issueReason ? 'ویرایش اختلال' : 'ثبت اختلال'}
                    </Button>
                  </>
                )}
                {!historical &&
                  canDispatch &&
                  (row.dispatch === 'manual' || row.dispatch === 'ready') && (
                    <Button
                      size="sm"
                      onClick={(event) => open({ kind: 'dispatch', row }, event.currentTarget)}
                    >
                      ثبت ارسال
                    </Button>
                  )}
                {!historical && row.dispatch === 'existing' && (
                  <ButtonLink
                    size="sm"
                    variant="outline"
                    href={'/shipping?orderId=' + row.orderId}
                    prefetch={false}
                  >
                    مدیریت مرسوله
                  </ButtonLink>
                )}
                {!historical && row.dispatch === 'plating' && (
                  <ButtonLink
                    size="sm"
                    variant="outline"
                    href={'/fulfillment/shipping-tools?orderId=' + row.orderId}
                    prefetch={false}
                  >
                    بررسی پیش‌نیاز ارسال
                  </ButtonLink>
                )}
                <ButtonLink
                  size="sm"
                  variant="ghost"
                  href={'/orders/' + row.orderId}
                  prefetch={false}
                >
                  جزئیات
                </ButtonLink>
                {!orderId && (row.suppliedAt || row.issueReason || historical) && (
                  <ButtonLink
                    size="sm"
                    variant="ghost"
                    prefetch={false}
                    href={href({
                      orderId: row.orderId,
                      view: 'all',
                      state: historical ? 'history' : 'active',
                    })}
                  >
                    سابقه عملیات
                  </ButtonLink>
                )}
              </div>
            </li>
          ))}
        </ul>
        {pages > 1 && (
          <nav aria-label="صفحه‌بندی صف" className="flex items-center gap-3 text-sm">
            {data.page > 1 && (
              <ButtonLink size="sm" variant="outline" href={href({ page: String(data.page - 1) })}>
                صفحه قبل
              </ButtonLink>
            )}
            <span>
              {formatAdminInteger(data.page)} از {formatAdminInteger(pages)}
            </span>
            {data.page < pages && (
              <ButtonLink size="sm" variant="outline" href={href({ page: String(data.page + 1) })}>
                صفحه بعد
              </ButtonLink>
            )}
          </nav>
        )}
        {orderId && data.history.length > 0 && (
          <section aria-label="سابقه عملیات" className="space-y-2">
            <h2 className="font-bold">سابقه عملیات</h2>
            <ol className="space-y-2">
              {data.history.map((event, index) => (
                <li
                  key={event.createdAt + event.action + index}
                  className="space-y-1 rounded-lg border border-[var(--admin-color-border)] p-3 text-sm"
                >
                  <p className="font-semibold">
                    {eventLabels[event.action] ?? event.action} · {event.actorLabel} ·{' '}
                    {formatAdminDateTime(event.createdAt)}
                  </p>
                  {event.reason && (
                    <p className="break-words text-[var(--admin-color-muted)]">
                      {event.reason}
                      {event.followUpDay && <> · پیگیری {formatPlanningDay(event.followUpDay)}</>}
                    </p>
                  )}
                </li>
              ))}
            </ol>
          </section>
        )}
      </section>
      <BottomSheet
        open={action !== null}
        onOpenChange={(open) => {
          if (!open) setAction(null);
        }}
      >
        {action && (
          <BottomSheetContent
            title={
              action.kind === 'supply'
                ? 'تأیید تأمین کامل'
                : action.kind === 'issue'
                  ? 'اختلال تأمین'
                  : 'ثبت ارسال'
            }
            description={
              action.kind === 'supply'
                ? formatAdminInteger(action.rows.length) + ' سفارش'
                : action.row.orderNumber
            }
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              focusReturn.current?.focus();
            }}
          >
            <OrderCompletionActionForm
              action={action}
              carriers={carriers}
              onSaved={(message) => {
                setAction(null);
                setSelection([]);
                setNotice(message);
                router.refresh();
              }}
            />
          </BottomSheetContent>
        )}
      </BottomSheet>
      {workflowOrder && (
        <OrderWorkflowDialog
          key={workflowOrder}
          orderId={workflowOrder}
          carriers={carriers}
          permissions={permissions}
          onClose={() => setWorkflowOrder(null)}
          restoreFocus={() =>
            (workflowTrigger.current?.isConnected
              ? workflowTrigger.current
              : queueRegion.current
            )?.focus()
          }
        />
      )}
    </div>
  );
}

function CompletionCustomer({ row }: { row: CompletionRow }) {
  const { title } = orderCardCustomer(row.customer, row.recipientName, row.customerPhone);

  return (
    <div className="min-w-0 space-y-0.5 lg:col-start-2 lg:row-start-1">
      <h2 className="text-sm font-extrabold wrap-anywhere sm:text-base">
        <bdi>{title}</bdi>
      </h2>
      <p className="text-xs text-[var(--admin-color-muted)] wrap-anywhere">
        شماره سفارش <bdi>{row.orderNumber}</bdi>
      </p>
      <p className="text-xs text-[var(--admin-color-muted)]">
        {orderChannelLabels[row.channel]} · {formatAdminInteger(row.itemCount)} کالا
      </p>
    </div>
  );
}

function CompletionItems({ items }: { items: CompletionRow['items'] }) {
  const displayed = items?.slice(0, visibleItemCount) ?? [];
  const remaining = items?.slice(visibleItemCount) ?? [];

  return (
    <div className="min-w-0 space-y-1.5">
      {displayed.length > 0 ? (
        <ul aria-label="اقلام سفارش" className="space-y-1.5">
          {displayed.map((item) => (
            <CompletionItem key={item.id} item={item} />
          ))}
        </ul>
      ) : (
        <p className="text-xs text-[var(--admin-color-muted)]">
          {items ? 'قلم فعالی ثبت نشده است' : 'جزئیات اقلام در دسترس نیست'}
        </p>
      )}
      {remaining.length > 0 && (
        <details>
          <summary className="w-fit cursor-pointer rounded-sm text-xs font-medium leading-6 text-[var(--admin-color-primary)] focus-visible:outline-2 focus-visible:outline-offset-2">
            {formatAdminInteger(remaining.length)} قلم دیگر
          </summary>
          <ul aria-label="سایر اقلام سفارش" className="mt-1 space-y-1.5">
            {remaining.map((item) => (
              <CompletionItem key={item.id} item={item} />
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

function CompletionItem({ item }: { item: NonNullable<CompletionRow['items']>[number] }) {
  return (
    <li className="flex min-w-0 items-center gap-2">
      <OrderItemThumbnail key={item.imageUrl} imageUrl={item.imageUrl} />
      <div className="min-w-0 wrap-anywhere">
        <p className="text-sm font-semibold">{item.productName}</p>
        <p className="text-xs text-[var(--admin-color-muted)]">
          {[
            formatAdminInteger(item.quantity) + ' عدد',
            item.sizeLabel && 'سایز ' + item.sizeLabel,
            item.variantName,
          ]
            .filter(Boolean)
            .join(' · ')}
        </p>
      </div>
    </li>
  );
}

function CompletionStatus({ row, historical }: { row: CompletionRow; historical: boolean }) {
  const dispatchLabel = dispatchLabels[row.dispatch];
  return (
    <div className="flex flex-wrap gap-1">
      {historical ? (
        <Badge tone="neutral">{closedStatuses[row.status] ?? 'خاتمه‌یافته'}</Badge>
      ) : (
        <Badge tone={row.suppliedAt ? 'success' : 'warning'}>
          {row.suppliedAt ? 'تأمین‌شده' : 'در انتظار تأمین'}
        </Badge>
      )}
      {!historical && row.funding === 'deposit' && (
        <Badge tone="info">{row.suppliedAt ? 'در انتظار تسویه' : 'بیعانه تأییدشده'}</Badge>
      )}
      {!historical && dispatchLabel && <Badge tone="info">{dispatchLabel}</Badge>}
      {!historical && row.urgent && <Badge tone="warning">فوری</Badge>}
      {row.late && <Badge tone="danger">عقب‌افتاده</Badge>}
    </div>
  );
}
