import type { components } from '@hamidian/contracts';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { formatAdminToman } from '@/lib/presentation/formatters';
import { CampaignProductPricePreview } from './campaign-product-price-preview';

vi.mock('@/components/campaigns/campaign-product-search', () => ({
  CampaignProductSearch: ({ onSelect }: { onSelect: (slug: string) => void }) => (
    <button onClick={() => onSelect('silver-ring')}>انتخاب انگشتر</button>
  ),
}));
vi.mock('@/lib/campaigns/campaign-selection', () => ({ useCampaignTaxonomy: () => ({}) }));

const campaignId = 'c1509877-c09d-4172-8d94-8b918c48a8d1';

afterEach(() => vi.unstubAllGlobals());

it('shows the saved special price even when customer conditions prevent a final price', async () => {
  const preview: components['schemas']['CampaignProductPricePreviewDto'] = {
    name: 'انگشتر نقره',
    prices: [
      {
        variantId: null,
        label: 'قیمت پیش‌فرض',
        active: true,
        regularToman: 3_950_000,
        specialPriceStatus: 'VALID',
        specialPriceToman: 3_800_000,
        offer: {
          campaignId,
          name: 'قیمت ویژه',
          endsAt: '2026-12-22T00:00:00.000Z',
          conditions: ['CUSTOMER'],
          minimumToman: null,
          price: null,
        },
      },
      {
        variantId: '5e9d8cab-0197-49b3-baf1-ba1ae08b2474',
        label: 'سایز ۵۲',
        active: true,
        regularToman: 3_950_000,
        specialPriceStatus: 'MISSING',
        specialPriceToman: null,
        offer: null,
      },
    ],
  };
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json(preview)));
  render(<CampaignProductPricePreview campaignId={campaignId} />);

  fireEvent.click(screen.getByRole('button', { name: 'انتخاب انگشتر' }));

  const product = await screen.findByRole('row', { name: /قیمت پیش‌فرض/ });
  const variant = screen.getByRole('row', { name: /سایز ۵۲/ });
  expect(screen.getByRole('columnheader', { name: 'قیمت ویژهٔ ثبت‌شده' })).toBeVisible();
  expect(within(product).getByText(formatAdminToman(3_800_000))).toBeVisible();
  expect(within(product).getByText('شرایط مشتری')).toBeVisible();
  expect(within(product).getByText('مشروط')).toBeVisible();
  expect(within(variant).getByText('قیمت ویژه تعیین نشده')).toBeVisible();
  expect(within(variant).queryByText(formatAdminToman(3_800_000))).toBeNull();
});

it('explains a missing campaign base, records it explicitly and refreshes the saved preview', async () => {
  const productId = 'c72cb42b-9ba7-4e31-9a75-b7c98e3e2681';
  const missing = {
    variantId: null,
    label: 'قیمت پیش‌فرض',
    active: true,
    regularToman: 3_950_000,
    campaignBasePriceToman: null,
    campaignBasePriceValid: false,
    offer: null,
  };
  const result = (row: typeof missing | object) =>
    Response.json({ productId, name: 'انگشتر نقره', prices: [row] });
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce(result(missing))
    .mockResolvedValueOnce(Response.json({ valid: true }))
    .mockResolvedValueOnce(
      result({ ...missing, campaignBasePriceToman: 3_950_000, campaignBasePriceValid: true }),
    );
  vi.stubGlobal('fetch', fetcher);
  render(<CampaignProductPricePreview campaignId={campaignId} canWriteBasePrice />);
  fireEvent.click(screen.getByRole('button', { name: 'انتخاب انگشتر' }));
  expect(await screen.findByText('قیمت پایه ثبت نشده')).toBeVisible();
  expect(screen.getByText('قیمت پایهٔ معتبر برای محاسبه موجود نیست')).toBeVisible();
  fireEvent.click(screen.getByText('ثبت قیمت پایه'));
  fireEvent.change(screen.getByRole('textbox', { name: 'دلیل ثبت قیمت پایه' }), {
    target: { value: 'تأیید مدیر QA' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'تأیید قیمت پایه' }));
  expect(fetcher).toHaveBeenNthCalledWith(
    2,
    `/api/pricing/products/${productId}/campaign-base-price`,
    expect.objectContaining({
      method: 'PATCH',
      body: JSON.stringify({
        baseToman: 3_950_000,
        expectedBaseToman: null,
        reason: 'تأیید مدیر QA',
      }),
    }),
  );
  expect(await screen.findByRole('row', { name: /قیمت پیش‌فرض/ })).toBeVisible();
  expect(fetcher).toHaveBeenCalledTimes(3);
});
