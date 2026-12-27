import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { AdminOrder } from '@/lib/orders/orders-model';
import type { OrderWorkflow } from '@/lib/fulfillment/order-workflow-model';
import { OrderCompletionCenter } from './order-completion-center';

const { refreshMock } = vi.hoisted(() => ({ refreshMock: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: refreshMock }) }));

function order(shipment: AdminOrder['shipment'] = null): AdminOrder {
  return {
    id: 'order-1',
    orderNumber: 'HS-1701',
    customerNote: null,
    status: 'PROCESSING',
    merchandiseTotalToman: 2_500_000,
    platingTotalToman: 0,
    discountTotalToman: 0,
    shippingTotalToman: 80_000,
    taxTotalToman: 0,
    grandTotalToman: 2_580_000,
    reservationExpiresAt: '2026-09-07T12:15:00.000Z',
    paidAt: '2026-09-07T12:05:00.000Z',
    cancelledAt: null,
    deliveredAt: null,
    shippingSelection: null,
    returnAuthorization: null,
    createdAt: '2026-09-07T12:00:00.000Z',
    updatedAt: '2026-09-07T12:05:00.000Z',
    customer: { id: 'user-1', name: 'علی رضایی', phone: '09121234567' },
    address: {
      recipientName: 'علی رضایی',
      phone: '09121234567',
      province: 'تهران',
      city: 'تهران',
      addressLine: 'خیابان نمونه',
      postalCode: '1234567890',
    },
    items: [],
    payment: {
      id: 'payment-1',
      status: 'PAID',
      amountToman: 2_580_000,
      refundedAmountToman: 0,
      paidAt: '2026-09-07T12:05:00.000Z',
      updatedAt: '2026-09-07T12:05:00.000Z',
      attempts: [],
    },
    shipment,
    timeline: [],
  };
}

const readyShipment: NonNullable<AdminOrder['shipment']> = {
  id: 'shipment-1',
  provider: 'manual',
  serviceCode: 'manual-standard',
  serviceName: 'پست پیشتاز',
  status: 'READY',
  providerCreationState: 'CREATED',
  shippingCostToman: 80_000,
  totalWeightGrams: 8.5,
  estimatedDeliveryDays: 3,
  providerShipmentId: 'manual:order-1',
  trackingCode: null,
  deliveryType: 'POST',
  shippedAt: null,
  deliveredAt: null,
  createdAt: '2026-09-07T13:00:00.000Z',
  updatedAt: '2026-09-07T13:00:00.000Z',
  timeline: [],
};

function completionCenter(currentOrder: AdminOrder, canUpdateStatus = true) {
  return (
    <OrderCompletionCenter
      orders={[currentOrder]}
      carriers={[]}
      failed={false}
      permissions={{
        canUpdateStatus,
        canCreateShipment: true,
        canCompletePlating: true,
        canApproveDeposit: true,
      }}
    />
  );
}

function renderCenter(currentOrder: AdminOrder) {
  return render(completionCenter(currentOrder));
}

function workflow(shipment: OrderWorkflow['shipment'] = null): OrderWorkflow {
  return {
    orderId: 'order-1',
    orderNumber: 'HS-1701',
    customer: 'علی رضایی',
    channel: 'WEBSITE',
    status: 'PROCESSING',
    paid: true,
    customerSmsEnabled: true,
    supply: {
      orderId: 'order-1',
      orderNumber: 'HS-1701',
      revision: 3,
      funding: 'settled',
      suppliedAt: '2026-09-07T12:30:00.000Z',
      issueReason: null,
      followUpDay: null,
      dispatch: shipment ? 'ready' : 'manual',
      carrierName: null,
    },
    plating: null,
    items: [],
    shippingSelection: null,
    shipment,
  };
}

describe('OrderCompletionCenter', () => {
  beforeEach(() => {
    refreshMock.mockReset();
    vi.stubGlobal('fetch', vi.fn());
  });

  it('creates the next shipment from the unified flow without requiring a note', async () => {
    const fetchMock = vi
      .mocked(fetch)
      .mockResolvedValueOnce(Response.json(workflow()))
      .mockResolvedValueOnce(Response.json({}, { status: 201 }))
      .mockResolvedValueOnce(Response.json(workflow(readyShipment)));
    renderCenter(order());

    expect(fetchMock).not.toHaveBeenCalled();
    fireEvent.click(screen.getAllByRole('button', { name: 'مدیریت سفارش' })[0]);
    expect(
      await screen.findByRole('heading', { name: 'اقدام بعدی: ساخت مرسوله' }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText(/یادداشت عملیات/)).not.toBeRequired();
    expect(screen.getByLabelText(/زمان تقریبی تحویل/)).not.toBeRequired();
    expect(screen.queryByRole('checkbox', { name: /ارسال پیامک/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'ساخت مرسوله' }));

    expect(
      await screen.findByRole('heading', { name: 'اقدام بعدی: تحویل مرسوله به ارسال‌کننده' }),
    ).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/shipping/orders/order-1/manual',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({
          serviceName: 'ارسال استاندارد',
        }),
      }),
    );
    expect(refreshMock).toHaveBeenCalledOnce();
  });

  it('hands a shipment over without tracking and can suppress the customer SMS', async () => {
    const fetchMock = vi
      .mocked(fetch)
      .mockResolvedValueOnce(Response.json(workflow(readyShipment)))
      .mockResolvedValueOnce(Response.json({ changed: 1 }))
      .mockResolvedValueOnce(
        Response.json({
          ...workflow({ ...readyShipment, status: 'HANDED_OVER' }),
          status: 'SHIPPED',
        }),
      );
    renderCenter(order(readyShipment));

    fireEvent.click(screen.getAllByRole('button', { name: 'مدیریت سفارش' })[0]);
    expect(await screen.findByLabelText(/کد رهگیری/)).not.toBeRequired();
    const sms = screen.getByRole('checkbox', { name: 'ارسال پیامک این مرحله به مشتری' });
    expect(sms).toBeChecked();
    fireEvent.click(sms);
    fireEvent.click(screen.getByRole('button', { name: 'تأیید ثبت ارسال' }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3));
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/shipping/orders/order-1/dispatch',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ revision: 3, sendCustomerSms: false }),
      }),
    );
  });

  it('keeps courier tracking hidden and allows a muted social order to be dispatched with a note', async () => {
    const ready = workflow({ ...readyShipment, deliveryType: 'COURIER' });
    const fetchMock = vi
      .mocked(fetch)
      .mockResolvedValueOnce(
        Response.json({
          ...ready,
          channel: 'WHATSAPP',
          customerSmsEnabled: false,
          supply: { ...ready.supply, deliveryType: 'COURIER', customerSmsEnabled: false },
        }),
      )
      .mockResolvedValueOnce(Response.json({ changed: 1 }))
      .mockResolvedValueOnce(Response.json(ready));
    renderCenter(order(readyShipment));
    fireEvent.click(screen.getAllByRole('button', { name: 'مدیریت سفارش' })[0]);
    const sms = await screen.findByRole('checkbox', { name: /ارسال پیامک این مرحله/ });
    expect(sms).toBeDisabled();
    expect(sms).not.toBeChecked();
    expect(screen.queryByLabelText(/کد رهگیری/)).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/یادداشت عملیات/), {
      target: { value: ' تحویل به پیک ' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'تأیید ثبت ارسال' }));
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/shipping/orders/order-1/dispatch',
        expect.objectContaining({
          body: JSON.stringify({ revision: 3, sendCustomerSms: false, note: 'تحویل به پیک' }),
        }),
      ),
    );
  });

  it('requires the actual plating cost and accepts an explicit zero without optional fields', async () => {
    const active = { ...workflow(), plating: 'IN_PROGRESS' };
    const fetchMock = vi
      .mocked(fetch)
      .mockResolvedValueOnce(Response.json(active))
      .mockResolvedValueOnce(Response.json({}))
      .mockResolvedValueOnce(Response.json({ ...active, plating: 'COMPLETED' }));
    renderCenter(order());
    fireEvent.click(screen.getAllByRole('button', { name: 'مدیریت سفارش' })[0]);
    const submit = await screen.findByRole('button', { name: 'تکمیل عملیات آبکاری' });
    fireEvent.submit(submit.closest('form')!);
    const cost = screen.getByLabelText(/هزینه واقعی آبکاری/);
    expect(cost).toHaveAttribute('aria-invalid', 'true');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    fireEvent.change(cost, { target: { value: '۰' } });
    fireEvent.click(submit);
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/plating-operations/orders/order-1/complete',
        expect.objectContaining({ body: JSON.stringify({ actualCostToman: 0 }) }),
      ),
    );
  });

  it('blocks duplicate shipment submissions and requires a fresh read after a conflict', async () => {
    let resolveMutation!: (response: Response) => void;
    const fetchMock = vi
      .mocked(fetch)
      .mockResolvedValueOnce(Response.json(workflow(readyShipment)))
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveMutation = resolve;
          }),
      )
      .mockResolvedValueOnce(
        Response.json({
          ...workflow({ ...readyShipment, status: 'HANDED_OVER' }),
          status: 'SHIPPED',
        }),
      );
    renderCenter(order(readyShipment));

    fireEvent.click(screen.getAllByRole('button', { name: 'مدیریت سفارش' })[0]);
    const button = await screen.findByRole('button', { name: 'تأیید ثبت ارسال' });
    const form = button.closest('form')!;
    fireEvent.submit(form);
    fireEvent.submit(form);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    resolveMutation(Response.json({ message: 'وضعیت مرسوله تغییر کرده است.' }, { status: 409 }));

    fireEvent.click(await screen.findByRole('button', { name: 'دریافت دوباره مراحل' }));
    expect(
      await screen.findByRole('heading', { name: 'اقدام بعدی: ثبت مرسوله در مسیر' }),
    ).toBeVisible();
    expect(screen.queryByRole('button', { name: 'تأیید ثبت ارسال' })).not.toBeInTheDocument();
  });

  it('removes a selected delivery form if the write permission is revoked while open', async () => {
    const shipped = { ...readyShipment, status: 'HANDED_OVER' } as const;
    const currentOrder = { ...order(shipped), status: 'SHIPPED' } as const;
    const fetchMock = vi
      .mocked(fetch)
      .mockResolvedValueOnce(Response.json({ ...workflow(shipped), status: 'SHIPPED' }));
    const view = renderCenter(currentOrder);
    fireEvent.click(screen.getAllByRole('button', { name: 'مدیریت سفارش' })[0]);
    fireEvent.click(await screen.findByRole('button', { name: 'ثبت تحویل به مشتری' }));
    expect(screen.getByRole('heading', { name: 'اقدام بعدی: ثبت تحویل به مشتری' })).toBeVisible();

    view.rerender(completionCenter(currentOrder, false));
    expect(screen.getByRole('dialog', { name: 'علی رضایی' })).toBeVisible();
    expect(screen.getByText('مجوز انجام این مرحله را ندارید.')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'ثبت تحویل به مشتری' })).not.toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('aborts the old read and shows only the newly opened order', async () => {
    let resolveOld!: (response: Response) => void;
    const second = { ...order(), id: 'order-2', orderNumber: 'HS-1702' };
    const fetchMock = vi
      .mocked(fetch)
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveOld = resolve;
          }),
      )
      .mockResolvedValueOnce(
        Response.json({
          ...workflow(),
          orderId: second.id,
          orderNumber: second.orderNumber,
          customer: 'مشتری دوم',
        }),
      );
    render(
      <OrderCompletionCenter
        orders={[order(), second]}
        carriers={[]}
        failed={false}
        permissions={{
          canUpdateStatus: true,
          canCreateShipment: true,
          canCompletePlating: true,
          canApproveDeposit: true,
        }}
      />,
    );

    const buttons = screen.getAllByRole('button', { name: 'مدیریت سفارش' });
    fireEvent.click(buttons[0]);
    const firstSignal = fetchMock.mock.calls[0][1]?.signal;
    fireEvent.click(screen.getByRole('button', { name: 'بستن' }));
    expect(firstSignal?.aborted).toBe(true);
    fireEvent.click(buttons[1]);
    await act(async () => resolveOld(Response.json(workflow())));
    expect(await screen.findByRole('dialog', { name: 'مشتری دوم' })).toBeVisible();
    expect(screen.queryByRole('dialog', { name: 'علی رضایی' })).not.toBeInTheDocument();
  });
});
