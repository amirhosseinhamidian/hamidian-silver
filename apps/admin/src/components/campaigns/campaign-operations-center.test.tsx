import { render, screen, within } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { components } from '@hamidian/contracts';

import { CampaignOperationsCenter } from './campaign-operations-center';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

type Props = ComponentProps<typeof CampaignOperationsCenter>;
type Health = components['schemas']['CampaignOperationsHealthDto'];

const campaign: Props['campaign'] = {
  id: 'festival-id',
  revision: 4,
  kind: 'FESTIVAL',
  status: 'ACTIVE',
  name: 'جشنوارهٔ تست',
  trackingId: 'festival-test',
  archivedAt: null,
  startsAt: '2026-11-26T08:00:00.000Z',
  endsAt: '2026-11-26T18:00:00.000Z',
  budget: {
    discountBudgetToman: 10_000,
    committedDiscountToman: 3_000,
    remainingDiscountToman: 7_000,
    usedOrders: 1,
    remainingUses: null,
    blockers: [],
    warnings: [],
  },
  history: [],
};

const festival = {
  version: 4,
  navigation: true,
  announcement: false,
  publicationError: null,
  stockShortfallProducts: 1,
  missingDefaultPriceProducts: 0,
} satisfies NonNullable<NonNullable<Props['data']>['festival']>;

const data = {
  publication: 'LIVE',
  festival,
  landingSlug: 'festival-test',
  checkedAt: '2026-11-26T10:00:00.000Z',
  orders: {
    registered: 26,
    confirmed: 0,
    awaitingReceipt: 0,
    rejectedReceipt: 0,
    pending: 26,
    paymentFailed: 0,
    reconciliation: 0,
    cancelled: 0,
    expired: 0,
    overdueReservations: 0,
  },
  orderPage: 1,
  orderItems: [],
  hasMoreOrders: true,
  quota: { products: 26, limit: 26, reserved: 0, manualSold: 0, siteSold: 0, remaining: 26 },
  quotaPage: 1,
  quotaItems: [],
  hasMoreQuotas: true,
  finance: { confirmedMerchandiseDiscountToman: 0, confirmedShippingDiscountToman: 0 },
  salesRuleConfigured: true,
} satisfies NonNullable<Props['data']>;

function healthResponse(alerts: Health['alerts'], canReadBudget = false) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () =>
      Response.json({
        checkedAt: data.checkedAt,
        alerts,
        canReadBudget,
      } satisfies Health),
    ),
  );
}

afterEach(() => vi.unstubAllGlobals());

describe('campaign operations', () => {
  it('keeps order state and sort in pagination and links the health alerts to their filters', async () => {
    healthResponse([
      { code: 'STOCK_SHORTFALL', count: 1, severity: 'BUSINESS' },
      { code: 'RECEIPT_REVIEW', count: 3, severity: 'BUSINESS' },
      { code: 'OVERDUE_RESERVATION', count: 2, severity: 'CRITICAL' },
    ]);
    render(
      <CampaignOperationsCenter
        campaign={campaign}
        data={{
          ...data,
          orders: { ...data.orders, awaitingReceipt: 3, overdueReservations: 2 },
        }}
        listQuery={{ page: '3' }}
        orderState="PENDING"
        orderSort="oldest"
        canWrite
        canReadAudit
        canEditCatalog
      />,
    );
    expect(screen.getByRole('link', { name: 'مشاهدهٔ صفحه در فروشگاه' })).toHaveAttribute(
      'href',
      expect.stringMatching(/\/campaigns\/festival-test$/),
    );
    expect(await screen.findByText(/کسری موجودی نسبت به ماندهٔ سهمیه/)).toBeVisible();
    expect(screen.getByRole('link', { name: 'قانون تخفیف ثبت شده' })).toHaveAttribute(
      'href',
      '/campaigns/festivals/festival-id?step=promotion&page=3',
    );
    const receiptAlert = screen.getByText(/رسید در انتظار بررسی · ۳/).closest('li')!;
    const expiredAlert = screen.getByText(/رزرو گذشته از مهلت · ۲/).closest('li')!;
    expect(within(receiptAlert).getByRole('link')).toHaveAttribute(
      'href',
      '/campaigns/festivals/festival-id?page=3&step=orders&orderState=RECEIPT_REVIEW&orderSort=oldest#campaign-orders',
    );
    expect(within(expiredAlert).getByRole('link')).toHaveAttribute(
      'href',
      '/campaigns/festivals/festival-id?page=3&step=orders&orderState=OVERDUE_RESERVATION&orderSort=oldest#campaign-orders',
    );
    expect(screen.getByRole('progressbar')).toHaveAttribute('value', '3000');
    expect(screen.getByRole('button', { name: 'توقف اضطراری' })).toBeVisible();
    const pager = screen.getByRole('navigation', { name: 'صفحات سفارش‌های کمپین' });
    expect(within(pager).getByRole('link', { name: 'صفحهٔ بعد' }).getAttribute('href')).toBe(
      '/campaigns/festivals/festival-id?step=operations&page=3&orderPage=2&orderState=PENDING&orderSort=oldest#campaign-orders',
    );
  });

  it('shows the publication blocker and limits actions for the read-only role', async () => {
    healthResponse([{ code: 'PUBLICATION', count: 1, severity: 'CRITICAL' }]);
    render(
      <CampaignOperationsCenter
        campaign={{
          ...campaign,
          status: 'PAUSED',
          budget: {
            ...campaign.budget,
            blockers: ['No discount budget remains for this campaign.'],
          },
        }}
        data={{
          ...data,
          publication: 'INACTIVE',
          festival: {
            ...festival,
            navigation: false,
            publicationError: 'The collection has no sellable products.',
          },
          finance: null,
        }}
        orderSort="newest"
        canWrite={false}
        canReadAudit={false}
        canEditCatalog={false}
      />,
    );
    expect(await screen.findByText(/نیاز به بررسی انتشار · ۱/)).toBeVisible();
    expect(screen.getByRole('link', { name: 'باز کردن تنظیمات لندینگ' })).toBeVisible();
    expect(screen.queryByRole('link', { name: 'مشاهدهٔ صفحه در فروشگاه' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'مدیریت سهمیه و فروش دستی' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'گزارش عملیات مدیران' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'توقف اضطراری' })).toBeNull();
    expect(screen.queryByRole('progressbar')).toBeNull();
    expect(screen.queryByText('ماندهٔ بودجهٔ تخفیف')).toBeNull();
    expect(screen.queryByRole('link', { name: 'بررسی موانع و هشدارهای قانون و بودجه' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'گزارش مالی و درآمد' })).toBeNull();
  });

  it('shows the finance report and budget signal for a sales offer only when finance data is allowed', async () => {
    healthResponse([{ code: 'BUDGET_LOW', count: 1, severity: 'BUSINESS' }], true);
    const props = {
      campaign: {
        ...campaign,
        kind: 'LEGACY',
        managementPurpose: 'SALES',
        trackingId: 'sales-test',
        budget: {
          ...campaign.budget,
          committedDiscountToman: 8_000,
          remainingDiscountToman: 2_000,
        },
      },
      data: { ...data, publication: 'NO_LANDING', festival: null, landingSlug: null },
      orderSort: 'newest',
      canWrite: false,
      canReadAudit: false,
      canEditCatalog: false,
    } satisfies Props;
    const { rerender } = render(<CampaignOperationsCenter {...props} />);
    expect(screen.getByRole('link', { name: 'گزارش مالی و درآمد' })).toHaveAttribute(
      'href',
      '/growth/campaigns/sales-test',
    );
    expect(await screen.findByRole('link', { name: 'بررسی بودجهٔ پیشنهاد' })).toHaveAttribute(
      'href',
      '/campaigns/sales?id=festival-id&step=operations#campaign-budget',
    );
    rerender(<CampaignOperationsCenter {...props} data={{ ...props.data, finance: null }} />);
    expect(screen.queryByRole('link', { name: 'بررسی بودجهٔ پیشنهاد' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'گزارش مالی و درآمد' })).toBeNull();
  });
});
