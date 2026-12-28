import { fireEvent, render, screen, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import type { CompletionQueue, CompletionRow } from '@/lib/fulfillment/order-completion-model';
import { OrderCompletionDashboard } from './order-completion-dashboard';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

const row: CompletionRow = {
  orderId: 'order-1',
  orderNumber: 'HS-001',
  revision: 1,
  channel: 'WEBSITE',
  customer: null,
  itemCount: 1,
  status: 'PROCESSING',
  funding: 'settled',
  urgent: false,
  late: false,
  dueDay: null,
  ownerId: null,
  suppliedAt: null,
  suppliedBy: null,
  issueReason: null,
  followUpDay: null,
  dispatch: 'blocked',
  carrierName: null,
  shippedAt: null,
};

function renderQueue(orders: CompletionRow[]) {
  const data: CompletionQueue = {
    today: '2026-09-07',
    total: orders.length,
    page: 1,
    pageSize: 20,
    staff: [],
    stats: { supplyToday: 0, late: 0, urgent: 0, ready: 0 },
    orders,
    history: [],
  };

  render(
    <OrderCompletionDashboard
      data={data}
      query="view=supply"
      carriers={[]}
      permissions={{
        canUpdateStatus: false,
        canCreateShipment: false,
        canCompletePlating: false,
        canApproveDeposit: false,
      }}
    />,
  );
}

it('falls back from customer to recipient, mobile, then missing identity in a read-only queue', () => {
  renderQueue([
    { ...row, customer: 'خریدار نمونه', recipientName: 'گیرندهٔ دیگر' },
    { ...row, orderId: 'order-2', customer: ' ', recipientName: 'گیرندهٔ نمونه' },
    { ...row, orderId: 'order-3', customerPhone: '+989123456789' },
    { ...row, orderId: 'order-4', items: [] },
  ]);

  for (const name of ['خریدار نمونه', 'گیرندهٔ نمونه', '۰۹۱۲۳۴۵۶۷۸۹', 'نام مشتری ثبت نشده']) {
    expect(screen.getByRole('heading', { name })).toBeVisible();
  }
  expect(screen.queryByText('گیرندهٔ دیگر')).not.toBeInTheDocument();
  expect(screen.getAllByText('جزئیات اقلام در دسترس نیست')).toHaveLength(3);
  expect(screen.getByText('قلم فعالی ثبت نشده است')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'تأمین شد' })).not.toBeInTheDocument();
  expect(screen.getAllByRole('link', { name: 'جزئیات' })).toHaveLength(4);
});

it('replaces an unavailable thumbnail while retaining the item snapshot', () => {
  renderQueue([
    {
      ...row,
      items: [
        {
          id: 'item-1',
          productName: 'انگشتر ثبت‌شده',
          quantity: 1,
          sizeLabel: '۵۲',
          variantName: 'براق',
          imageUrl: 'https://media.test/orders/snapshot.webp',
        },
      ],
    },
  ]);

  const list = screen.getByRole('list', { name: 'اقلام سفارش' });
  const image = list.querySelector('img');
  expect(image).toHaveAttribute('src', 'https://media.test/orders/snapshot.webp');
  fireEvent.error(image!);
  expect(list.querySelector('img')).not.toBeInTheDocument();
  expect(list.querySelector('svg')).toBeInTheDocument();
  expect(within(list).getByText('انگشتر ثبت‌شده')).toBeVisible();
  expect(within(list).getByText('۱ عدد · سایز ۵۲ · براق')).toBeVisible();
});
