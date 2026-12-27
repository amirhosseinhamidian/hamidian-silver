import type { AdminOrder, AdminShipmentStatus } from '@/lib/orders/orders-model';
import type { AdminPlatingOrder } from '@/lib/plating-operations/plating-operations-model';
import type { CompletionSupplyRow } from './order-completion-model';

export type OrderWorkflow = Readonly<{
  orderId: string;
  orderNumber: string;
  customer: string;
  channel: NonNullable<AdminOrder['channel']>;
  status: AdminOrder['status'];
  paid: boolean;
  customerSmsEnabled: boolean;
  supply: CompletionSupplyRow | null;
  plating: AdminPlatingOrder['fulfillmentStatus'] | 'BLOCKED' | null;
  items: ReadonlyArray<Pick<AdminOrder['items'][number], 'id' | 'productName' | 'quantity'>>;
  shippingSelection: Pick<
    NonNullable<AdminOrder['shippingSelection']>,
    'carrierId' | 'carrierName' | 'deliveryType'
  > | null;
  shipment: Pick<
    NonNullable<AdminOrder['shipment']>,
    | 'status'
    | 'providerCreationState'
    | 'providerShipmentId'
    | 'deliveryType'
    | 'serviceName'
    | 'trackingCode'
  > | null;
}>;

export const workflowActions = {
  processing: 'شروع آماده‌سازی سفارش',
  supply: 'تأیید تأمین کامل',
  issue: 'اختلال تأمین',
  platingStart: 'شروع عملیات آبکاری',
  platingComplete: 'تکمیل عملیات آبکاری',
  shipmentCreate: 'ساخت مرسوله',
  shipmentReady: 'ثبت آماده‌بودن مرسوله',
  dispatch: 'تحویل مرسوله به ارسال‌کننده',
  shipmentTransit: 'ثبت مرسوله در مسیر',
  shipmentDelivered: 'ثبت تحویل به مشتری',
} as const;

export type WorkflowAction = keyof typeof workflowActions;
export type WorkflowPermissions = Readonly<{
  canUpdateStatus: boolean;
  canCreateShipment: boolean;
  canCompletePlating: boolean;
  canApproveDeposit: boolean;
}>;

export const workflowShipmentStatus: Partial<Record<WorkflowAction, AdminShipmentStatus>> = {
  shipmentReady: 'READY',
  shipmentTransit: 'IN_TRANSIT',
  shipmentDelivered: 'DELIVERED',
};

const handedOff = new Set(['HANDED_OVER', 'IN_TRANSIT', 'DELIVERED']);

export function resolveOrderWorkflow(data: OrderWorkflow, permissions: WorkflowPermissions) {
  const { status, shipment, paid, supply, plating } = data;
  const terminal = status === 'CANCELLED' || status === 'EXPIRED' || status === 'DELIVERED';
  const shipped = status === 'SHIPPED' || handedOff.has(shipment?.status ?? '');
  const settled = paid && (status === 'PAID' || status === 'PROCESSING');
  const deposit = supply?.funding === 'deposit';
  const canSupply = Boolean(
    supply &&
    (settled || (deposit && permissions.canApproveDeposit)) &&
    permissions.canUpdateStatus,
  );
  const shipmentProblem =
    shipment?.status === 'FAILED' ||
    shipment?.status === 'CANCELLED' ||
    shipment?.providerCreationState === 'UNKNOWN';
  const canDispatch = permissions.canCreateShipment && permissions.canUpdateStatus;
  const supplied = Boolean(supply?.suppliedAt);
  const actions: WorkflowAction[] = [];
  let stage = 'payment';
  let message = '';

  if (terminal) {
    stage = '';
    message = status === 'DELIVERED' ? 'سفارش تحویل شده است.' : 'این سفارش بسته شده است.';
  } else if (shipmentProblem && shipped) {
    stage = 'delivery';
    message = 'وضعیت مرسوله در ابزارهای ارسال نیاز به بررسی دارد.';
  } else if (shipped) {
    stage = 'delivery';
    if (
      permissions.canUpdateStatus &&
      shipment?.providerShipmentId &&
      shipment.status === 'HANDED_OVER'
    )
      actions.push('shipmentTransit', 'shipmentDelivered');
    if (
      permissions.canUpdateStatus &&
      shipment?.providerShipmentId &&
      shipment.status === 'IN_TRANSIT'
    )
      actions.push('shipmentDelivered');
    if (!shipment?.providerShipmentId || !handedOff.has(shipment.status))
      message = 'اطلاعات مرسوله در ابزارهای ارسال نیاز به بررسی دارد.';
    else if (shipment.status === 'DELIVERED')
      message = 'مرسوله تحویل شده است. وضعیت سفارش را در جزئیات بررسی کنید.';
  } else if (status === 'PAID' && settled) {
    stage = 'processing';
    if (permissions.canUpdateStatus) actions.push('processing');
  } else if (!supplied && (settled || deposit)) {
    stage = 'supply';
    if (canSupply) actions.push('supply', 'issue');
    if (!supply) message = 'اطلاعات تأمین در صف عملیات در دسترس نیست.';
  } else if (!settled) {
    message = 'ادامهٔ مراحل به تأیید کامل پرداخت نیاز دارد.';
  } else if (plating && plating !== 'COMPLETED') {
    stage = 'plating';
    if (plating === 'PENDING' && permissions.canUpdateStatus) actions.push('platingStart');
    if (plating === 'IN_PROGRESS' && permissions.canCompletePlating)
      actions.push('platingComplete');
    if (plating === 'CANCELLED') message = 'آبکاری لغو شده و نیاز به بررسی دارد.';
    if (plating === 'BLOCKED') message = 'آبکاری به تکمیل پیش‌نیازهای مالی سفارش نیاز دارد.';
  } else if (shipmentProblem) {
    stage = 'shipment';
    message = 'وضعیت مرسوله در ابزارهای ارسال نیاز به بررسی دارد.';
  } else if (!shipment || shipment.status === 'PENDING') {
    stage = 'shipment';
    if (!shipment && permissions.canCreateShipment) actions.push('shipmentCreate');
    if (
      shipment?.status === 'PENDING' &&
      shipment.providerShipmentId &&
      permissions.canUpdateStatus
    )
      actions.push('shipmentReady');
    if (shipment?.providerCreationState === 'IN_PROGRESS')
      message = 'ایجاد مرسوله نزد شرکت حمل‌ونقل در جریان است.';
    else if (shipment?.status === 'PENDING' && !shipment.providerShipmentId)
      message = 'آماده‌سازی مرسولهٔ حامل از صفحهٔ مدیریت ارسال انجام می‌شود.';
  } else {
    stage = 'dispatch';
    if (supply?.dispatch === 'ready' && canDispatch) actions.push('dispatch');
    if (supply?.dispatch !== 'ready') message = 'آمادگی مرسوله برای ثبت ارسال را بررسی کنید.';
  }

  const steps = [
    { id: 'payment', label: 'پرداخت', complete: paid },
    {
      id: 'processing',
      label: 'آماده‌سازی',
      complete: status === 'PROCESSING' || shipped || status === 'DELIVERED',
    },
    {
      id: 'supply',
      label: 'تأمین',
      complete: supplied,
      issue: Boolean(supply?.issueReason && !supplied),
    },
    {
      id: 'plating',
      label: 'آبکاری',
      complete: plating === 'COMPLETED',
      skipped: plating === null,
      issue: plating === 'CANCELLED' || plating === 'BLOCKED',
    },
    {
      id: 'shipment',
      label: 'مرسوله',
      complete: Boolean(shipment && shipment.status !== 'PENDING'),
      issue: shipmentProblem && !shipped,
    },
    { id: 'dispatch', label: 'ارسال', complete: shipped },
    {
      id: 'delivery',
      label: 'تحویل',
      complete: status === 'DELIVERED',
      issue: shipmentProblem && shipped,
    },
  ];

  return {
    steps,
    stage,
    terminal,
    actions,
    message: message || (actions.length ? '' : 'مجوز انجام این مرحله را ندارید.'),
  };
}
