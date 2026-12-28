'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button, ButtonLink } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Input, Textarea } from '@/components/ui/form-control';
import { FormField } from '@/components/ui/form-field';
import { MoneyInput } from '@/components/ui/money-input';
import { Select } from '@/components/ui/select';
import {
  resolveOrderWorkflow,
  workflowActions,
  workflowShipmentStatus,
  type OrderWorkflow,
  type WorkflowAction,
  type WorkflowPermissions,
} from '@/lib/fulfillment/order-workflow-model';
import { submitOrderOperation } from '@/lib/orders/order-operation-request';
import { orderChannelLabels } from '@/lib/orders/orders-model';
import {
  formatAdminInteger,
  parseAdminWholeToman,
  toAsciiDigits,
} from '@/lib/presentation/formatters';
import type { AdminShippingCarrier } from '@/lib/shipping/shipping-pricing-model';
import { OrderCompletionActionForm } from './order-completion-action-form';
import { OrderStageSmsField } from './order-stage-sms-field';

const statusLabels = {
  PENDING_PAYMENT: 'در انتظار پرداخت',
  PAID: 'پرداخت‌شده',
  PROCESSING: 'در حال آماده‌سازی',
  SHIPPED: 'ارسال‌شده',
  DELIVERED: 'تحویل‌شده',
  CANCELLED: 'لغوشده',
  EXPIRED: 'منقضی‌شده',
};

type ReadResult = { version: number; data: OrderWorkflow } | { version: number; error: string };

export function OrderWorkflowDialog({
  orderId,
  carriers,
  permissions,
  onClose,
  restoreFocus,
}: {
  orderId: string;
  carriers: readonly AdminShippingCarrier[];
  permissions: WorkflowPermissions;
  onClose: () => void;
  restoreFocus: () => void;
}) {
  const router = useRouter();
  const [version, setVersion] = useState(0);
  const [read, setRead] = useState<ReadResult>();
  const [notice, setNotice] = useState('');
  const [stale, setStale] = useState('');
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const result = read?.version === version ? read : undefined;
  const data = result && 'data' in result ? result.data : undefined;
  const orderBase = `/api/orders/${encodeURIComponent(orderId)}`;

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch(`${orderBase}/workflow`, {
          signal: controller.signal,
          cache: 'no-store',
        });
        const body = await response.json();
        if (controller.signal.aborted) return;
        if (response.ok && body?.orderId === orderId) setRead({ version, data: body });
        else setRead({ version, error: body?.message || 'دریافت مراحل سفارش ناموفق بود.' });
      } catch {
        if (!controller.signal.aborted)
          setRead({ version, error: 'دریافت مراحل سفارش ناموفق بود.' });
      }
    }
    void load();
    return () => controller.abort();
  }, [orderBase, orderId, version]);

  function changeBusy(next: boolean) {
    busyRef.current = next;
    setBusy(next);
  }

  function reload() {
    setStale('');
    setVersion((value) => value + 1);
    router.refresh();
  }

  function saved(message: string) {
    setNotice(message);
    reload();
  }

  function refreshRequired(message: string) {
    setNotice('');
    setStale(message);
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busyRef.current) onClose();
      }}
    >
      <DialogContent
        size="lg"
        title={data ? <bdi>{data.customer}</bdi> : 'مدیریت سفارش'}
        description={
          data ? (
            <>
              <bdi>{data.orderNumber}</bdi> · {orderChannelLabels[data.channel]} ·{' '}
              {statusLabels[data.status]}
            </>
          ) : (
            'مراحل سفارش'
          )
        }
        hideClose={busy}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          restoreFocus();
        }}
      >
        <div className="space-y-4" aria-busy={!result || busy}>
          {notice && <Alert tone="success">{notice}</Alert>}
          {!result && (
            <p role="status" className="text-sm">
              در حال دریافت مراحل سفارش…
            </p>
          )}
          {result && 'error' in result && <Alert tone="danger">{result.error}</Alert>}
          {stale && (
            <Alert tone="warning">{stale} برای ادامه، مراحل سفارش را دوباره دریافت کنید.</Alert>
          )}
          {(stale || (result && 'error' in result)) && (
            <Button variant="outline" onClick={reload}>
              دریافت دوباره مراحل
            </Button>
          )}
          {data && !stale && (
            <WorkflowDetails
              key={version}
              data={data}
              carriers={carriers}
              permissions={permissions}
              busy={busy}
              onBusyChange={changeBusy}
              onSaved={saved}
              onRefreshRequired={refreshRequired}
            />
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function WorkflowDetails({
  data,
  carriers,
  permissions,
  busy,
  onBusyChange,
  onSaved,
  onRefreshRequired,
}: {
  data: OrderWorkflow;
  carriers: readonly AdminShippingCarrier[];
  permissions: WorkflowPermissions;
  busy: boolean;
  onBusyChange: (busy: boolean) => void;
  onSaved: (message: string) => void;
  onRefreshRequired: (message: string) => void;
}) {
  const { steps, stage, terminal, actions, message } = resolveOrderWorkflow(data, permissions);
  const [choice, setChoice] = useState<WorkflowAction>();
  const action = choice && actions.includes(choice) ? choice : actions[0];
  const orderId = encodeURIComponent(data.orderId);
  const row = data.supply;
  const queueAction = !row
    ? null
    : action === 'supply'
      ? { kind: 'supply' as const, rows: [row] }
      : action === 'issue' || action === 'dispatch'
        ? { kind: action, row }
        : null;

  return (
    <>
      <ol aria-label="مراحل سفارش" className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {steps.map((step) => {
          const current = step.id === stage;
          const state = step.issue
            ? 'دارای اختلال'
            : step.skipped
              ? 'نیاز ندارد'
              : step.complete
                ? 'انجام‌شده'
                : current && actions.length
                  ? 'مرحلهٔ فعلی'
                  : terminal || current
                    ? 'غیرقابل انجام'
                    : 'در انتظار';
          const tone = step.issue
            ? 'danger'
            : step.complete
              ? 'success'
              : current && actions.length
                ? 'info'
                : 'neutral';
          return (
            <li
              key={step.id}
              aria-current={current ? 'step' : undefined}
              className="space-y-1 rounded-[var(--admin-radius-md)] border border-[var(--admin-color-border)] bg-[var(--admin-color-surface-subtle)] p-2.5"
            >
              <p className="text-sm font-bold">{step.label}</p>
              <Badge tone={tone}>{state}</Badge>
            </li>
          );
        })}
      </ol>
      <Card title="خلاصه سفارش">
        {data.items.length > 0 ? (
          <ul className="space-y-1 text-sm">
            {data.items.map(({ id, productName, quantity }) => (
              <li key={id} className="wrap-anywhere">
                {productName} · {formatAdminInteger(quantity)} عدد
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm">قلم فعالی ثبت نشده است.</p>
        )}
        {data.shipment && (
          <p className="mt-2 text-sm text-[var(--admin-color-muted)] wrap-anywhere">
            مرسوله · {data.shipment.serviceName ?? 'روش ارسال ثبت نشده'}
            {data.shipment.trackingCode && (
              <>
                {' '}
                · رهگیری <bdi>{data.shipment.trackingCode}</bdi>
              </>
            )}
          </p>
        )}
      </Card>
      {row?.issueReason && !row.suppliedAt && (
        <Alert tone="warning">اختلال تأمین · {row.issueReason}</Alert>
      )}
      {message && <Alert tone={data.status === 'DELIVERED' ? 'success' : 'info'}>{message}</Alert>}
      {action && (
        <Card
          title={`اقدام بعدی: ${action === 'issue' && row?.issueReason ? 'ویرایش اختلال تأمین' : workflowActions[action]}`}
        >
          {actions.length > 1 && (
            <div className="mb-3 flex flex-wrap gap-2">
              {actions.map((value) => (
                <Button
                  key={value}
                  size="sm"
                  variant={value === action ? 'secondary' : 'outline'}
                  aria-pressed={value === action}
                  disabled={busy}
                  onClick={() => setChoice(value)}
                >
                  {value === 'issue' && row?.issueReason
                    ? 'ویرایش اختلال تأمین'
                    : workflowActions[value]}
                </Button>
              ))}
            </div>
          )}
          {queueAction ? (
            <OrderCompletionActionForm
              key={action}
              action={queueAction}
              carriers={carriers}
              onBusyChange={onBusyChange}
              onSaved={onSaved}
              onRefreshRequired={onRefreshRequired}
            />
          ) : (
            <WorkflowOperationForm
              key={action}
              data={data}
              action={action}
              carriers={carriers}
              busy={busy}
              onBusyChange={onBusyChange}
              onSaved={onSaved}
              onRefreshRequired={onRefreshRequired}
            />
          )}
        </Card>
      )}
      <div className="flex flex-wrap gap-2">
        <ButtonLink href={`/orders/${orderId}`} variant="ghost" size="sm" prefetch={false}>
          جزئیات سفارش
        </ButtonLink>
        {data.shipment && (
          <ButtonLink
            href={`/shipping?orderId=${orderId}`}
            variant="ghost"
            size="sm"
            prefetch={false}
          >
            مدیریت مرسوله
          </ButtonLink>
        )}
      </div>
    </>
  );
}

function WorkflowOperationForm({
  data,
  action,
  carriers,
  busy,
  onBusyChange,
  onSaved,
  onRefreshRequired,
}: {
  data: OrderWorkflow;
  action: WorkflowAction;
  carriers: readonly AdminShippingCarrier[];
  busy: boolean;
  onBusyChange: (busy: boolean) => void;
  onSaved: (message: string) => void;
  onRefreshRequired: (message: string) => void;
}) {
  const [carrier, setCarrier] = useState(carriers[0]?.id ?? 'custom');
  const [cost, setCost] = useState('');
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState<
    Partial<Record<'cost' | 'serviceName' | 'days' | 'note', string>>
  >({});
  const submitting = useRef(false);
  const sendsSms = action === 'processing' || action === 'shipmentDelivered';
  const platingAction = action === 'platingStart' || action === 'platingComplete';

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current) return;
    const form = new FormData(event.currentTarget);
    const value = (name: string) => String(form.get(name) ?? '').trim();
    const note = value('note');
    const sms = data.customerSmsEnabled && form.has('sendCustomerSms');
    setError('');
    setFieldErrors({});
    if (note && note.length < 3 && (platingAction || action === 'shipmentCreate')) {
      setFieldErrors({ note: 'در صورت وارد کردن یادداشت، دست‌کم سه حرف بنویسید.' });
      return;
    }
    const id = encodeURIComponent(data.orderId);
    let path: string;
    let method: 'POST' | 'PATCH' = 'POST';
    let payload: Record<string, string | number | boolean>;

    if (action === 'processing') {
      path = `/api/orders/${id}/status`;
      method = 'PATCH';
      payload = { status: 'PROCESSING', sendCustomerSms: sms, ...(note && { reason: note }) };
    } else if (platingAction) {
      path = `/api/plating-operations/orders/${id}/${action === 'platingStart' ? 'start' : 'complete'}`;
      payload = note ? { note } : {};
      if (action === 'platingComplete') {
        const actualCost = parseAdminWholeToman(cost);
        if (actualCost === null || actualCost > 2_147_483_647) {
          setFieldErrors({
            cost: 'هزینهٔ واقعی آبکاری را از صفر تا ۲٬۱۴۷٬۴۸۳٬۶۴۷ تومان وارد کنید.',
          });
          return;
        }
        const reference = toAsciiDigits(value('externalReference'));
        payload = {
          ...payload,
          actualCostToman: actualCost,
          ...(reference && { externalReference: reference }),
        };
      }
    } else if (action === 'shipmentCreate') {
      path = `/api/shipping/orders/${id}/manual`;
      const daysText = toAsciiDigits(value('days'));
      const days = Number(daysText);
      const carrierId =
        data.shippingSelection?.carrierId ?? (carrier !== 'custom' ? carrier : undefined);
      const serviceName = value('serviceName');
      const serviceError =
        !carrierId && serviceName.length < 2 ? 'نام روش ارسال را وارد کنید.' : undefined;
      const daysError =
        daysText && (!/^\d+$/.test(daysText) || days < 1 || days > 30)
          ? 'زمان تقریبی تحویل را بین ۱ تا ۳۰ روز وارد کنید.'
          : undefined;
      if (serviceError || daysError) {
        setFieldErrors({ serviceName: serviceError, days: daysError });
        return;
      }
      payload = {
        ...(carrierId ? { carrierId } : { serviceName }),
        ...(daysText && { estimatedDeliveryDays: days }),
        ...(note && { reason: note }),
      };
    } else {
      const status = workflowShipmentStatus[action];
      if (!status) return;
      path = `/api/shipping/orders/${id}/status`;
      method = 'PATCH';
      payload = {
        status,
        ...(sendsSms && { sendCustomerSms: sms }),
        ...(note && { reason: note }),
      };
    }

    submitting.current = true;
    onBusyChange(true);
    try {
      const result = await submitOrderOperation(path, payload, method);
      if (!result.error) onSaved(`${workflowActions[action]} با موفقیت ثبت شد.`);
      else if (result.needsRefresh) onRefreshRequired(result.error);
      else setError(result.error);
    } finally {
      submitting.current = false;
      onBusyChange(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <fieldset className="space-y-4" disabled={busy}>
        {action === 'platingComplete' && (
          <>
            <FormField
              id="completion-plating-cost"
              label="هزینه واقعی آبکاری (تومان)"
              required
              error={fieldErrors.cost}
            >
              {(props) => (
                <MoneyInput
                  {...props}
                  wholeToman
                  value={cost}
                  onChange={(event) => setCost(event.target.value)}
                />
              )}
            </FormField>
            <FormField id="completion-plating-reference" label="شماره فاکتور یا مرجع کارگاه">
              {(props) => <Input {...props} name="externalReference" maxLength={255} />}
            </FormField>
          </>
        )}
        {action === 'shipmentCreate' && (
          <>
            {data.shippingSelection ? (
              <Alert tone="info">
                روش انتخاب‌شدهٔ مشتری · {data.shippingSelection.carrierName}
              </Alert>
            ) : (
              <FormField id="completion-carrier" label="روش ارسال" required>
                {(props) => (
                  <Select
                    {...props}
                    value={carrier}
                    onValueChange={setCarrier}
                    disabled={busy}
                    options={[
                      ...carriers.map(({ id, name }) => ({ value: id, label: name })),
                      { value: 'custom', label: 'ورود نام دستی' },
                    ]}
                  />
                )}
              </FormField>
            )}
            {!data.shippingSelection && carrier === 'custom' && (
              <FormField
                id="completion-service-name"
                label="نام شیوه ارسال"
                required
                error={fieldErrors.serviceName}
              >
                {(props) => (
                  <Input
                    {...props}
                    name="serviceName"
                    defaultValue="ارسال استاندارد"
                    required
                    minLength={2}
                    maxLength={200}
                  />
                )}
              </FormField>
            )}
            <FormField
              id="completion-estimated-days"
              label="زمان تقریبی تحویل (روز، اختیاری)"
              error={fieldErrors.days}
            >
              {(props) => <Input {...props} name="days" inputMode="numeric" maxLength={2} />}
            </FormField>
          </>
        )}
        {sendsSms && <OrderStageSmsField enabled={data.customerSmsEnabled} />}
        <FormField
          id="completion-operation-note"
          label="یادداشت عملیات (اختیاری)"
          error={fieldErrors.note}
        >
          {(props) => <Textarea {...props} name="note" maxLength={platingAction ? 1000 : 500} />}
        </FormField>
      </fieldset>
      {error && <Alert tone="danger">{error}</Alert>}
      <Button type="submit" loading={busy}>
        {workflowActions[action]}
      </Button>
    </form>
  );
}
