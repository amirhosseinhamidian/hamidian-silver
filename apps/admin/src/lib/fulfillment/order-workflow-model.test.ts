import { describe, expect, it } from 'vitest';
import {
  resolveOrderWorkflow,
  type OrderWorkflow,
  type WorkflowPermissions,
} from './order-workflow-model';

const permissions: WorkflowPermissions = {
  canUpdateStatus: true,
  canCreateShipment: true,
  canCompletePlating: true,
  canApproveDeposit: true,
};

const supply: NonNullable<OrderWorkflow['supply']> = {
  orderId: 'order-1',
  orderNumber: 'HS-001',
  revision: 0,
  funding: 'settled',
  suppliedAt: null,
  issueReason: null,
  followUpDay: null,
  dispatch: 'blocked',
  carrierName: null,
};

const order: OrderWorkflow = {
  orderId: supply.orderId,
  orderNumber: supply.orderNumber,
  customer: 'مشتری',
  channel: 'INSTAGRAM',
  status: 'PROCESSING',
  paid: true,
  customerSmsEnabled: true,
  supply,
  plating: null,
  items: [],
  shippingSelection: null,
  shipment: null,
};

const readyShipment: NonNullable<OrderWorkflow['shipment']> = {
  status: 'READY',
  providerCreationState: 'CREATED',
  providerShipmentId: 'manual:order-1',
  deliveryType: 'POST',
  serviceName: 'ارسال نمونه',
  trackingCode: null,
};

describe('order workflow stages', () => {
  it('allows authorized deposit supply and keeps shipment blocked until the payment settles', () => {
    const deposit = {
      ...order,
      status: 'PENDING_PAYMENT',
      paid: false,
      supply: { ...supply, funding: 'deposit' },
    } as const;
    expect(resolveOrderWorkflow(deposit, permissions).actions).toEqual(['supply', 'issue']);
    expect(
      resolveOrderWorkflow(deposit, { ...permissions, canApproveDeposit: false }).actions,
    ).toEqual([]);
    expect(
      resolveOrderWorkflow(
        {
          ...deposit,
          supply: { ...deposit.supply, suppliedAt: '2026-12-27' },
          shipment: readyShipment,
        },
        permissions,
      ),
    ).toMatchObject({ stage: 'payment', actions: [] });
  });

  it('requires full supply, completed plating, and both dispatch permissions before handoff', () => {
    expect(
      resolveOrderWorkflow({ ...order, shipment: readyShipment }, permissions).actions,
    ).toEqual(['supply', 'issue']);
    const supplied = {
      ...order,
      shipment: readyShipment,
      supply: { ...supply, suppliedAt: '2026-12-27', dispatch: 'ready' },
    } as const;
    expect(
      resolveOrderWorkflow({ ...supplied, plating: 'IN_PROGRESS' }, permissions).actions,
    ).toEqual(['platingComplete']);
    expect(
      resolveOrderWorkflow(
        { ...supplied, plating: 'IN_PROGRESS' },
        { ...permissions, canCompletePlating: false },
      ).actions,
    ).toEqual([]);
    expect(
      resolveOrderWorkflow(supplied, { ...permissions, canCreateShipment: false }).actions,
    ).toEqual([]);
    expect(resolveOrderWorkflow(supplied, permissions).actions).toEqual(['dispatch']);
  });

  it('respects actual shipment steps and keeps historical terminal orders read-only', () => {
    const shipped = {
      ...order,
      status: 'SHIPPED',
      shipment: { ...readyShipment, status: 'HANDED_OVER' },
    } as const;
    expect(resolveOrderWorkflow(shipped, permissions).actions).toEqual([
      'shipmentTransit',
      'shipmentDelivered',
    ]);
    expect(
      resolveOrderWorkflow(
        { ...shipped, shipment: { ...shipped.shipment, status: 'FAILED' } },
        permissions,
      ).actions,
    ).toEqual([]);
    expect(resolveOrderWorkflow({ ...shipped, status: 'DELIVERED' }, permissions)).toMatchObject({
      terminal: true,
      actions: [],
    });
  });
});
