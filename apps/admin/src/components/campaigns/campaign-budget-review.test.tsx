import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { CampaignDetail } from '@/lib/campaigns/campaign-model';
import { formatAdminToman } from '@/lib/presentation/formatters';
import { CampaignBudgetReview } from './campaign-budget-review';

vi.mock('./campaign-product-search', () => ({ CampaignProductSearch: () => null }));

const id = '4138cb94-849a-482f-8724-a58b890a9a4f';
const other = '1213b85d-d163-49cb-8606-51aa34ad21db';
const variantId = 'bd2eae7d-a258-4008-b6db-27f0b5cf46fe';

afterEach(() => vi.unstubAllGlobals());

it('submits a variant, coupon and comparison offer, then shows the ordinary-price remainder', async () => {
  const campaign = {
    id,
    activityVersion: 2,
    managementPurpose: 'SALES',
    revision: 2,
    productSlugs: ['ring'],
    audience: 'ALL_CUSTOMERS',
    plannedChannelCostToman: null,
    budget: {
      discountBudgetToman: 500_000,
      committedDiscountToman: 0,
      remainingDiscountToman: 500_000,
      usedOrders: 0,
      remainingUses: null,
      blockers: [],
      warnings: [],
    },
  } satisfies Partial<CampaignDetail>;
  const request = vi.fn(async (url: string, init?: RequestInit) => {
    if (url.includes('/product-preview?'))
      return Response.json({
        name: 'انگشتر',
        prices: [
          { variantId: null, active: true, label: 'پیش‌فرض' },
          { variantId, active: true, label: 'سایز ۵۲' },
        ],
      });
    if (url.startsWith('/api/campaigns?'))
      return Response.json({
        page: 1,
        hasMore: false,
        items: [{ id: other, name: 'پیشنهاد مقایسه', status: 'DRAFT' }],
      });
    if (url.endsWith('/simulation'))
      return Response.json({
        merchandiseToman: 4_000_000,
        eligibleSubtotalToman: 2_000_000,
        shippingToman: 0,
        merchandiseDiscountToman: 200_000,
        shippingDiscountToman: 0,
        payableToman: 3_800_000,
        variantLabels: { [variantId]: 'انگشتر · سایز ۵۲' },
        offerPlan: {
          offers: [],
          couponStatus: 'BETTER_OFFER',
          quotaLimited: true,
          ordinaryItems: [
            {
              lineId: variantId,
              variantId,
              quantity: 1,
              quotaLimited: true,
              unitRegularToman: 2_000_000,
            },
          ],
        },
      });
    throw new Error(`Unexpected endpoint: ${url}, method ${init?.method}`);
  });
  vi.stubGlobal('fetch', request);
  render(
    <CampaignBudgetReview
      campaign={campaign}
      rule={{
        kind: 'PERCENT',
        value: 1_000,
        minSubtotalToman: 0,
        maxDiscountToman: 500_000,
        maxDiscountBps: 5_000,
        priority: 1,
        bundleProductSlugs: [],
        expectedVersion: 0,
      }}
    />,
  );

  await waitFor(() => {
    expect(screen.getByRole('combobox', { name: 'واریانت' })).toHaveTextContent('سایز ۵۲');
  });
  fireEvent.click(screen.getByRole('button', { name: 'دریافت پیشنهادهای فروش V2' }));
  fireEvent.click(await screen.findByRole('checkbox', { name: 'پیشنهاد مقایسه' }));
  fireEvent.change(screen.getByLabelText('تعداد', { exact: false }), { target: { value: '۲' } });
  fireEvent.change(screen.getByLabelText('کد تخفیف نمونه'), { target: { value: 'WINTER' } });
  fireEvent.click(screen.getByRole('button', { name: 'محاسبهٔ سبد نمونه' }));

  expect(await screen.findByText(formatAdminToman(3_800_000))).toBeVisible();
  expect(screen.getByRole('list', { name: 'واحدهای مازاد سهمیه' })).toHaveTextContent(
    'انگشتر · سایز ۵۲',
  );
  await waitFor(() => {
    const call = request.mock.calls.find(([url]) => url.endsWith('/simulation'));
    expect(JSON.parse(String(call?.[1]?.body))).toMatchObject({
      expectedRevision: 2,
      couponCode: 'WINTER',
      candidateCampaignIds: [other],
      items: [{ slug: 'ring', variantId, quantity: 2 }],
    });
  });
});
