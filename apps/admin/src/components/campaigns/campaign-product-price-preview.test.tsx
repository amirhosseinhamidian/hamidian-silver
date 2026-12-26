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
