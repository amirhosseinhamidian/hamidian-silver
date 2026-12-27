'use client';

import { useRef, useState, type FormEvent } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { DualCalendarPicker } from '@/components/ui/dual-calendar-picker';
import { Input, Textarea } from '@/components/ui/form-control';
import { Select } from '@/components/ui/select';
import type {
  CompletionSupplyRow,
  RecordDispatch,
  SupplyConfirmation,
  SupplyIssue,
} from '@/lib/fulfillment/order-completion-model';
import { submitOrderOperation } from '@/lib/orders/order-operation-request';
import { toAsciiDigits } from '@/lib/presentation/formatters';
import type { AdminShippingCarrier } from '@/lib/shipping/shipping-pricing-model';

export type CompletionAction =
  | { kind: 'supply'; rows: CompletionSupplyRow[] }
  | { kind: 'issue' | 'dispatch'; row: CompletionSupplyRow };

export function OrderCompletionActionForm({
  action,
  carriers,
  onSaved,
  onBusyChange,
  onRefreshRequired,
  hideTracking = false,
}: {
  action: CompletionAction;
  carriers: readonly AdminShippingCarrier[];
  onSaved: (message: string) => void;
  onBusyChange?: (busy: boolean) => void;
  onRefreshRequired?: (message: string) => void;
  hideTracking?: boolean;
}) {
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const submitting = useRef(false);
  const [carrier, setCarrier] = useState(carriers[0]?.id ?? 'manual');
  const hasDeposit =
    action.kind === 'supply' && action.rows.some(({ funding }) => funding === 'deposit');
  const needsCarrier =
    action.kind === 'dispatch' && action.row.dispatch === 'manual' && !action.row.carrierName;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current) return;
    const form = new FormData(event.currentTarget);
    const value = (name: string) => String(form.get(name) ?? '').trim();
    submitting.current = true;
    setPending(true);
    onBusyChange?.(true);
    setError('');
    function finish(result: Awaited<ReturnType<typeof submitOrderOperation>>, message: string) {
      if (!result.error) onSaved(message);
      else if (result.needsRefresh && onRefreshRequired) onRefreshRequired(result.error);
      else setError(result.error);
    }
    try {
      if (action.kind === 'supply') {
        const body: SupplyConfirmation = {
          entries: action.rows.map(({ orderId, revision }) => ({ orderId, revision })),
          approveDeposit: value('approveDeposit') === 'on',
        };
        const result = await submitOrderOperation('/api/order-completion/supply', body);
        finish(result, 'تأمین سفارش ثبت شد.');
      } else if (action.kind === 'issue') {
        const body: SupplyIssue = {
          orderId: action.row.orderId,
          revision: action.row.revision,
          reason: value('reason'),
          followUpDay: value('followUpDay'),
        };
        const result = await submitOrderOperation('/api/order-completion/issue', body);
        finish(result, 'اختلال تأمین ثبت شد.');
      } else {
        const body: RecordDispatch = {
          revision: action.row.revision,
          ...(needsCarrier &&
            (carrier === 'manual'
              ? { serviceName: value('serviceName') }
              : { carrierId: carrier })),
          trackingCode: toAsciiDigits(value('trackingCode')) || undefined,
          sendCustomerSms: value('sendCustomerSms') === 'on',
        };
        const result = await submitOrderOperation(
          '/api/shipping/orders/' + action.row.orderId + '/dispatch',
          body,
          'POST',
        );
        finish(result, 'ارسال سفارش ثبت شد.');
      }
    } finally {
      submitting.current = false;
      setPending(false);
      onBusyChange?.(false);
    }
  }

  return (
    <form className="space-y-4" onSubmit={submit}>
      {action.kind === 'supply' && (
        <>
          <p className="text-sm">تأیید می‌کنم همهٔ اقلام سفارش‌های انتخاب‌شده تأمین شده‌اند.</p>
          <ul className="flex flex-wrap gap-x-3 gap-y-1 text-sm font-semibold">
            {action.rows.map((row) => (
              <li key={row.orderId}>
                <bdi>{row.orderNumber}</bdi>
              </li>
            ))}
          </ul>
          {hasDeposit && (
            <Checkbox
              name="approveDeposit"
              required
              label="تأمین سفارش بیعانه‌ای را پیش از تسویه تأیید می‌کنم."
            />
          )}
        </>
      )}
      {action.kind === 'issue' && (
        <>
          <label className="grid gap-1.5 text-sm font-semibold">
            دلیل اختلال
            <Textarea
              name="reason"
              required
              minLength={3}
              maxLength={500}
              defaultValue={action.row.issueReason ?? ''}
            />
          </label>
          <DualCalendarPicker
            label="موعد پیگیری"
            name="followUpDay"
            kind="date"
            required
            defaultValue={action.row.followUpDay ?? ''}
          />
        </>
      )}
      {action.kind === 'dispatch' && (
        <>
          {needsCarrier ? (
            <div className="grid gap-2 text-sm font-semibold">
              <label htmlFor="dispatch-carrier">روش ارسال</label>
              <Select
                id="dispatch-carrier"
                value={carrier}
                onValueChange={setCarrier}
                options={[
                  ...carriers.map(({ id, name }) => ({ value: id, label: name })),
                  { value: 'manual', label: 'روش ارسال دیگر' },
                ]}
              />
              {carrier === 'manual' && (
                <Input
                  name="serviceName"
                  aria-label="نام روش ارسال"
                  required
                  minLength={2}
                  maxLength={200}
                />
              )}
            </div>
          ) : (
            action.row.carrierName && <p className="text-sm">روش ارسال {action.row.carrierName}</p>
          )}
          {!hideTracking && (
            <label className="grid gap-1.5 text-sm font-semibold">
              کد رهگیری (اختیاری)
              <Input name="trackingCode" maxLength={255} dir="ltr" />
            </label>
          )}
          <Checkbox name="sendCustomerSms" defaultChecked label="ارسال پیامک طبق تنظیمات سفارش" />
        </>
      )}
      {error && <Alert tone="danger">{error}</Alert>}
      <Button type="submit" loading={pending}>
        {action.kind === 'supply'
          ? 'ثبت تأمین'
          : action.kind === 'issue'
            ? 'ثبت اختلال'
            : 'تأیید ثبت ارسال'}
      </Button>
    </form>
  );
}
