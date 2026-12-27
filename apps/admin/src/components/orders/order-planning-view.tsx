'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { AdminIcon } from '@/components/layout/admin-icon';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { BottomSheet, BottomSheetContent, BottomSheetTrigger } from '@/components/ui/bottom-sheet';
import { Button, ButtonLink } from '@/components/ui/button';
import { DualCalendarPicker } from '@/components/ui/dual-calendar-picker';
import { Select } from '@/components/ui/select';
import {
  formatPlanningDay,
  planningPath,
  planningStates,
  type OrderPlan,
  type PlanningData,
  type PlanningOrder,
  type SaveOrderPlans,
} from '@/lib/orders/order-planning-model';
import { submitOrderOperation } from '@/lib/orders/order-operation-request';
import { orderCardCustomer, orderChannelLabels } from '@/lib/orders/orders-model';
import { formatAdminDateTime, formatAdminInteger } from '@/lib/presentation/formatters';
import { OrderPlanningCalendar, planningFieldClass } from './order-planning-calendar';

export function OrderPlanningView({
  data,
  query,
  canPlan,
  canEditCalendar,
}: {
  data: PlanningData;
  query: string;
  canPlan: boolean;
  canEditCalendar: boolean;
}) {
  const router = useRouter();
  const params = new URLSearchParams(query);
  const orderId = params.get('orderId');
  const history = params.get('state') === 'history';
  const [selection, setSelection] = useState<string[]>([]);
  const [mode, setMode] = useState<'MANUAL' | 'SUGGESTED' | null>(null);
  const [notice, setNotice] = useState('');
  const selected = data.orders.filter((order) => selection.includes(order.id));
  const allProposed =
    selected.length > 0 &&
    selected.every((order) => order.proposal && order.proposal.supplyDay >= data.today);
  const editable = canPlan && !history;
  const pages = Math.max(1, Math.ceil(data.total / data.pageSize));

  function pageLink(page: number) {
    const next = new URLSearchParams(query);
    next.set('page', String(page));
    return planningPath + '?' + next.toString();
  }

  function orderLink(id: string) {
    const next = new URLSearchParams({ orderId: id });
    if (history) next.set('state', 'history');
    return planningPath + '?' + next.toString();
  }

  return (
    <div className="space-y-5">
      {canEditCalendar && (
        <OrderPlanningCalendar
          key={data.calendar.revision}
          calendar={data.calendar}
          onSaved={() => {
            setNotice('تقویم کاری ذخیره شد.');
            router.refresh();
          }}
        />
      )}
      <form
        action={planningPath}
        className="grid items-end gap-3 rounded-xl border border-[var(--admin-color-border)] bg-[var(--admin-color-surface)] p-4 sm:grid-cols-2 xl:grid-cols-[2fr_1fr_1fr_1fr_auto]"
      >
        {orderId && <input type="hidden" name="orderId" value={orderId} />}
        <label className="grid gap-1.5 text-sm font-medium">
          جست‌وجوی سفارش
          <input
            name="q"
            defaultValue={params.get('q') ?? ''}
            maxLength={120}
            className={planningFieldClass}
            placeholder="شماره سفارش یا نام مشتری"
          />
        </label>
        <div className="grid gap-1.5 text-sm font-medium">
          <label htmlFor="planning-state">وضعیت برنامه</label>
          <Select
            id="planning-state"
            name="state"
            defaultValue={params.get('state') ?? 'active'}
            options={planningStates.map(([value, label]) => ({ value, label }))}
          />
        </div>
        <div className="grid gap-1.5 text-sm font-medium">
          <label htmlFor="planning-channel">کانال</label>
          <Select
            id="planning-channel"
            name="channel"
            defaultValue={params.get('channel') ?? ''}
            options={[
              { value: '', label: 'همه کانال‌ها' },
              { value: 'SOCIAL', label: 'همه کانال‌های سوشال' },
              ...Object.entries(orderChannelLabels).map(([value, label]) => ({ value, label })),
            ]}
          />
        </div>
        <div className="grid gap-1.5 text-sm font-medium">
          <label htmlFor="planning-owner">مسئول</label>
          <Select
            id="planning-owner"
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
      <section aria-label="صف برنامه‌ریزی" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
          <p className="text-[var(--admin-color-muted)]">
            {formatAdminInteger(data.total)} سفارش · امروز {formatPlanningDay(data.today)}
          </p>
          {orderId && (
            <ButtonLink variant="ghost" size="sm" href={planningPath}>
              نمایش همه سفارش‌ها
            </ButtonLink>
          )}
        </div>
        {editable && data.orders.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-[var(--admin-color-border)] p-3">
            <label className="flex min-h-10 items-center gap-2 px-2 text-sm">
              <input
                type="checkbox"
                className="size-4 accent-[var(--admin-color-primary)]"
                checked={selected.length === data.orders.length}
                onChange={(event) =>
                  setSelection(event.target.checked ? data.orders.map(({ id }) => id) : [])
                }
              />
              انتخاب این صفحه ({formatAdminInteger(selected.length)})
            </label>
            <BottomSheet
              open={mode !== null}
              onOpenChange={(open) => {
                if (!open) setMode(null);
              }}
            >
              {allProposed && (
                <BottomSheetTrigger asChild>
                  <Button onClick={() => setMode('SUGGESTED')}>تأیید پیشنهادها</Button>
                </BottomSheetTrigger>
              )}
              <BottomSheetTrigger asChild>
                <Button
                  variant="outline"
                  disabled={!selected.length}
                  onClick={() => setMode('MANUAL')}
                >
                  تعیین یا تغییر موعد
                </Button>
              </BottomSheetTrigger>
              {mode && (
                <BottomSheetContent
                  title={mode === 'SUGGESTED' ? 'تأیید موعدهای پیشنهادی' : 'تعیین یا تغییر موعد'}
                  description={formatAdminInteger(selected.length) + ' سفارش انتخاب شده'}
                >
                  <PlanEditor
                    mode={mode}
                    selected={selected}
                    staff={data.staff}
                    onSaved={(message) => {
                      setMode(null);
                      setSelection([]);
                      setNotice(message);
                      router.refresh();
                    }}
                  />
                </BottomSheetContent>
              )}
            </BottomSheet>
          </div>
        )}

        {!data.orders.length && <Alert>سفارشی برای فیلترهای انتخاب‌شده وجود ندارد.</Alert>}
        <ul className="space-y-2">
          {data.orders.map((order) => {
            const dates = order.plan ?? order.proposal;
            const items = order.items ?? [];
            const customer = orderCardCustomer(
              order.customer,
              order.recipientName,
              order.customerPhone,
            );
            return (
              <li
                key={order.id}
                className="grid min-w-0 grid-cols-[2.75rem_minmax(0,1fr)] items-start gap-3 rounded-xl border border-[var(--admin-color-border)] bg-[var(--admin-color-surface)] p-3 sm:grid-cols-[5.75rem_minmax(0,1fr)] sm:gap-4 sm:p-4 xl:grid-cols-[5.75rem_minmax(0,1fr)_minmax(11rem,0.65fr)]"
              >
                <div className="grid min-w-0 justify-items-start gap-2">
                  {editable && (
                    <label className="grid h-8 w-11 cursor-pointer place-items-center rounded-md bg-[var(--admin-color-surface-subtle)]">
                      <input
                        type="checkbox"
                        aria-label={'انتخاب سفارش ' + order.orderNumber}
                        className="size-4 accent-[var(--admin-color-primary)]"
                        checked={selection.includes(order.id)}
                        onChange={(event) =>
                          setSelection(
                            event.target.checked
                              ? [...selection, order.id]
                              : selection.filter((id) => id !== order.id),
                          )
                        }
                      />
                    </label>
                  )}
                  <div className="flex flex-wrap gap-1">
                    {items.length > 0 ? (
                      items
                        .slice(0, 4)
                        .map((item) => (
                          <PlanningItemThumbnail
                            key={item.id + ':' + item.imageUrl}
                            imageUrl={item.imageUrl}
                          />
                        ))
                    ) : (
                      <PlanningItemThumbnail imageUrl={null} />
                    )}
                    {items.length > 4 && (
                      <span className="w-full text-center text-xs text-[var(--admin-color-muted)]">
                        {formatAdminInteger(items.length - 4)} قلم دیگر
                      </span>
                    )}
                  </div>
                </div>
                <div className="min-w-0 space-y-2">
                  {items.length > 0 && (
                    <ul aria-label="اقلام سفارش" className="space-y-1">
                      {items.map((item) => (
                        <li
                          key={item.id}
                          className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-sm wrap-anywhere"
                        >
                          <span className="font-semibold">{item.productName}</span>
                          <span className="text-xs text-[var(--admin-color-muted)]">
                            {[
                              formatAdminInteger(item.quantity) + ' عدد',
                              item.sizeLabel && 'سایز ' + item.sizeLabel,
                              item.variantName,
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                  <div className="space-y-0.5">
                    <p className="text-sm font-bold wrap-anywhere">
                      <bdi>{customer.title}</bdi>
                    </p>
                    <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-xs text-[var(--admin-color-muted)]">
                      <Link
                        href={'/orders/' + order.id}
                        className="font-medium text-[var(--admin-color-primary)] wrap-anywhere hover:underline"
                      >
                        <bdi>{order.orderNumber}</bdi>
                      </Link>
                      <span>{orderChannelLabels[order.channel]}</span>
                      {order.createdAt && (
                        <time dateTime={order.createdAt}>
                          {formatAdminDateTime(order.createdAt)}
                        </time>
                      )}
                    </div>
                  </div>
                </div>
                <div className="col-start-2 min-w-0 space-y-2 border-t border-[var(--admin-color-border)] pt-2 text-sm xl:col-start-auto xl:border-s xl:border-t-0 xl:ps-4 xl:pt-0">
                  <div className="flex flex-wrap gap-1">
                    {order.plan ? (
                      <Badge tone="success">ثبت‌شده</Badge>
                    ) : order.proposal ? (
                      <Badge tone="info" className="whitespace-normal">
                        {order.proposal.supplyDay < data.today
                          ? 'پیشنهاد گذشته · نیازمند تعیین دستی'
                          : 'پیشنهاد · در انتظار تأیید'}
                      </Badge>
                    ) : (
                      <Badge tone="warning" className="whitespace-normal">
                        بدون پیشنهاد · نیازمند تعیین دستی
                      </Badge>
                    )}
                    {order.priority === 'URGENT' && <Badge tone="warning">فوری</Badge>}
                    {order.late && <Badge tone="danger">موعد تأمین گذشته</Badge>}
                  </div>
                  {dates && (
                    <dl className="flex flex-wrap gap-x-5 gap-y-2">
                      <div>
                        <dt className="text-xs text-[var(--admin-color-muted)]">تأمین</dt>
                        <dd>{formatPlanningDay(dates.supplyDay)}</dd>
                      </div>
                      <div>
                        <dt className="text-xs text-[var(--admin-color-muted)]">ارسال</dt>
                        <dd>{formatPlanningDay(dates.dispatchDay)}</dd>
                      </div>
                    </dl>
                  )}
                  {order.plan && (
                    <p className="text-xs text-[var(--admin-color-muted)] wrap-anywhere">
                      {[
                        [order.plan.supplyOwnerId, 'مسئول تأمین'],
                        [order.plan.dispatchOwnerId, 'مسئول ارسال'],
                      ]
                        .map(
                          ([id, label]) =>
                            id &&
                            label +
                              ' ' +
                              (data.staff.find((person) => person.id === id)?.label ??
                                'کاربر غیرفعال'),
                        )
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  )}
                  {order.plan && !orderId && (
                    <ButtonLink variant="ghost" size="sm" href={orderLink(order.id)}>
                      تاریخچه برنامه
                    </ButtonLink>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
        {pages > 1 && (
          <nav
            aria-label="صفحه‌بندی سفارش‌ها"
            className="flex flex-wrap items-center gap-3 text-sm"
          >
            {data.page > 1 && (
              <ButtonLink size="sm" variant="outline" href={pageLink(data.page - 1)}>
                صفحه قبل
              </ButtonLink>
            )}
            <span>
              {formatAdminInteger(data.page)} از {formatAdminInteger(pages)}
            </span>
            {data.page < pages && (
              <ButtonLink size="sm" variant="outline" href={pageLink(data.page + 1)}>
                صفحه بعد
              </ButtonLink>
            )}
          </nav>
        )}
        {orderId && data.planHistory.length > 0 && (
          <section className="space-y-3 pt-3" aria-label="تاریخچه برنامه">
            <h2 className="font-bold">تاریخچه برنامه</h2>
            <ol className="space-y-2">
              {data.planHistory.map((change) => (
                <li
                  key={change.revision}
                  className="space-y-1 rounded-xl border border-[var(--admin-color-border)] p-3 text-sm"
                >
                  <p className="font-semibold">
                    {change.revision === 1 ? 'ثبت اولیه' : 'تغییر برنامه'} ·{' '}
                    {formatAdminDateTime(change.createdAt)}
                    {change.actorLabel && ' · ' + change.actorLabel}
                  </p>
                  {change.before && <PlanDates label="قبلی" plan={change.before} />}
                  <PlanDates label="ثبت‌شده" plan={change.after} />
                  {change.reason && (
                    <p className="break-words text-[var(--admin-color-muted)]">
                      دلیل تغییر {change.reason}
                    </p>
                  )}
                </li>
              ))}
            </ol>
          </section>
        )}
      </section>
    </div>
  );
}

function PlanningItemThumbnail({ imageUrl }: { imageUrl: string | null }) {
  const [failed, setFailed] = useState(false);
  return (
    <span className="relative grid size-11 shrink-0 place-items-center overflow-hidden rounded-md border border-[var(--admin-color-border)] bg-[var(--admin-color-surface-subtle)] text-[var(--admin-color-muted)]">
      {imageUrl && !failed ? (
        <Image
          src={imageUrl}
          alt=""
          sizes="44px"
          fill
          unoptimized
          className="object-contain"
          onError={() => setFailed(true)}
        />
      ) : (
        <AdminIcon name="products" className="size-4" />
      )}
    </span>
  );
}

function PlanDates({ label, plan }: { label: string; plan: OrderPlan }) {
  return (
    <p>
      {label} · تأمین {formatPlanningDay(plan.supplyDay)} · ارسال{' '}
      {formatPlanningDay(plan.dispatchDay)}
    </p>
  );
}

function PlanEditor({
  mode,
  selected,
  staff,
  onSaved,
}: {
  mode: 'MANUAL' | 'SUGGESTED';
  selected: PlanningOrder[];
  staff: PlanningData['staff'];
  onSaved: (message: string) => void;
}) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [first] = selected;
  const current = selected.length === 1 ? (first?.plan ?? first?.proposal) : null;
  const revising = selected.some((order) => order.plan);
  const options = [
    { value: 'keep', label: 'حفظ انتخاب فعلی' },
    { value: '', label: 'بدون مسئول' },
    ...staff.map(({ id, label }) => ({ value: id, label })),
  ];

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (loading) return;
    setError('');
    const form = new FormData(event.currentTarget);
    const supplyDay = String(form.get('supplyDay') ?? '');
    const dispatchDay = String(form.get('dispatchDay') ?? '') || null;
    const owner = (name: string) => {
      const value = String(form.get(name) ?? 'keep');
      return value === 'keep' ? undefined : value || null;
    };
    if (mode === 'MANUAL' && !supplyDay) {
      setError('موعد تأمین را انتخاب کنید.');
      return;
    }
    const entries = selected.flatMap((order): SaveOrderPlans['entries'] => {
      const dates =
        mode === 'SUGGESTED'
          ? order.proposal
          : {
              supplyDay,
              dispatchDay,
              supplyOwnerId: owner('supplyOwnerId'),
              dispatchOwnerId: owner('dispatchOwnerId'),
            };
      return dates
        ? [
            {
              ...dates,
              orderId: order.id,
              revision: order.plan?.revision ?? 0,
            },
          ]
        : [];
    });
    if (entries.length !== selected.length) {
      setError('برای همه سفارش‌های انتخاب‌شده موعد پیشنهادی وجود ندارد.');
      return;
    }
    setLoading(true);
    try {
      const body: SaveOrderPlans = {
        mode,
        entries,
        reason: String(form.get('reason') ?? '').trim(),
      };
      const result = await submitOrderOperation('/api/order-planning', body);
      if (result.error) setError(result.error);
      else
        onSaved(
          result.changed === 0 ? 'برنامه‌ها از قبل ثبت شده بودند.' : 'برنامه سفارش‌ها ذخیره شد.',
        );
    } finally {
      setLoading(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      {mode === 'MANUAL' && selected.length > 1 && (
        <p className="text-sm text-[var(--admin-color-muted)]">
          موعدها برای همهٔ سفارش‌های انتخاب‌شده ثبت می‌شوند. اگر موعد ارسال خالی باشد، موعد ارسال
          قبلی پاک می‌شود.
        </p>
      )}
      {mode === 'MANUAL' ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <DualCalendarPicker
            label="موعد تأمین"
            name="supplyDay"
            kind="date"
            required
            defaultValue={current?.supplyDay ?? ''}
          />
          <DualCalendarPicker
            label="موعد ارسال (اختیاری)"
            name="dispatchDay"
            kind="date"
            defaultValue={current?.dispatchDay ?? ''}
          />
          <Select
            aria-label="مسئول تأمین"
            name="supplyOwnerId"
            defaultValue="keep"
            options={options}
          />
          <Select
            aria-label="مسئول ارسال"
            name="dispatchOwnerId"
            defaultValue="keep"
            options={options}
          />
        </div>
      ) : (
        <ul className="space-y-1 text-sm">
          {selected.map(({ id, orderNumber, proposal }) => (
            <li key={id}>
              {orderNumber} · تأمین {formatPlanningDay(proposal?.supplyDay ?? null)} · ارسال{' '}
              {formatPlanningDay(proposal?.dispatchDay ?? null)}
            </li>
          ))}
        </ul>
      )}
      {mode === 'MANUAL' && (
        <label className="grid gap-1.5 text-sm font-medium">
          {revising ? 'دلیل تغییر برنامه' : 'یادداشت (اختیاری)'}
          <textarea
            name="reason"
            required={revising}
            minLength={revising ? 3 : undefined}
            maxLength={500}
            className={planningFieldClass + ' py-2'}
            rows={2}
          />
        </label>
      )}
      {error && <Alert tone="danger">{error}</Alert>}
      <Button type="submit" loading={loading}>
        ثبت برنامه
      </Button>
    </form>
  );
}
