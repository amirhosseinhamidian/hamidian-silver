import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { WalletMaintenanceReport } from '@/lib/reward-policies/wallet-maintenance';
import { WalletMaintenanceBalances } from './wallet-maintenance-balances';
import { WalletMaintenanceIssues } from './wallet-maintenance-issues';

const zeroTotals = {
  availableToman: 0,
  pendingToman: 0,
  reservedToman: 0,
  awaitingExpiryToman: 0,
  capturedToman: 0,
  expiredToman: 0,
  revokedToman: 0,
};

const issue: WalletMaintenanceReport['issues'][number] = {
  subject: 'RESERVATION',
  subjectId: 'reservation-example',
  userId: 'customer-example',
  orderId: 'order-example',
  orderNumber: '123',
  code: 'PAYMENT_UNCERTAIN',
  detectedAt: '2026-11-29T08:15:00Z',
  resolvedAt: null,
};

describe('wallet reconciliation report', () => {
  it('compares only current balances and keeps the two expiry states explicit', () => {
    render(
      <WalletMaintenanceBalances
        totals={{ ...zeroTotals, awaitingExpiryToman: 5, expiredToman: 11 }}
      />,
    );
    const chart = screen.getByRole('list', { name: /نمودار مقایسه/ });
    expect(within(chart).getByText('در انتظار ثبت انقضا')).toBeInTheDocument();
    expect(within(chart).queryByText('منقضیِ ثبت‌شده')).not.toBeInTheDocument();
    expect(screen.getByText('منقضیِ ثبت‌شده')).toBeInTheDocument();
  });

  it('explains zero current balances without drawing a chart', () => {
    render(<WalletMaintenanceBalances totals={{ ...zeroTotals, capturedToman: 20 }} />);
    expect(screen.getByText('همهٔ مانده‌های جاری در این گزارش صفرند.')).toBeInTheDocument();
    expect(screen.queryByRole('list', { name: /نمودار مقایسه/ })).not.toBeInTheDocument();
  });

  it('shows the reason and follow-up while respecting order permissions', () => {
    const view = (canReadOrders: boolean) => (
      <WalletMaintenanceIssues
        rows={[issue]}
        canReadOrders={canReadOrders}
        status="open"
        enabled
        page={1}
      />
    );
    const { rerender } = render(view(false));
    const mobile = screen.getByRole('region', { name: 'کارت‌های پرونده‌های تطبیق کیف پول' });
    expect(within(mobile).getByText(/آخرین وضعیت استعلام درگاه/)).toBeInTheDocument();
    expect(within(mobile).getByRole('link', { name: 'کیف پول مشتری' })).toHaveAttribute(
      'href',
      '/reward-policies/wallet-operations?userId=customer-example',
    );
    expect(within(mobile).queryByRole('link', { name: /سفارش/ })).not.toBeInTheDocument();
    rerender(view(true));
    expect(within(mobile).getByRole('link', { name: /سفارش/ })).toHaveAttribute(
      'href',
      '/orders?orderId=order-example',
    );
  });

  it('explains an empty open list when the reconciliation job is disabled', () => {
    render(
      <WalletMaintenanceIssues
        rows={[]}
        canReadOrders={false}
        status="open"
        enabled={false}
        page={1}
      />,
    );
    const mobile = screen.getByRole('region', { name: 'کارت‌های پرونده‌های تطبیق کیف پول' });
    expect(within(mobile).getByText(/توقف بررسی خودکار/)).toBeInTheDocument();
  });
});
