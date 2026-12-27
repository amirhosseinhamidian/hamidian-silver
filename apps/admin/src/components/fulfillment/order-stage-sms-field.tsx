import { Checkbox } from '@/components/ui/checkbox';

export function OrderStageSmsField({ enabled }: { enabled: boolean }) {
  return (
    <Checkbox
      name="sendCustomerSms"
      defaultChecked={enabled}
      disabled={!enabled}
      label="ارسال پیامک این مرحله به مشتری"
      description={enabled ? undefined : 'پیامک برای این سفارش غیرفعال است.'}
    />
  );
}
