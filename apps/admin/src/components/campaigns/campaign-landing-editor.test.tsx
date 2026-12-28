import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { CampaignDetail } from '@/lib/campaigns/campaign-model';
import { CampaignLandingEditor } from './campaign-landing-editor';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock('@/lib/campaigns/campaign-selection', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/campaigns/campaign-selection')>()),
  useCampaignTaxonomy: () => ({ data: { categories: [], brands: [] } }),
}));

afterEach(() => vi.unstubAllGlobals());

it('pins the draft festival destination and saves after field and server errors are corrected', async () => {
  const campaign = {
    id: '751535ae-86cb-4460-93ab-f5945e1d35dd',
    slug: 'fixture-winter',
    name: 'جشنواره نمونه',
    kind: 'FESTIVAL',
    activityVersion: 2,
    status: 'DRAFT',
    bannerPriority: 1,
    startsTehran: '1405-10-01 10:00',
    endsTehran: '1405-10-05 10:00',
  } as CampaignDetail;
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce(
      Response.json(
        {
          error: {
            message:
              'placements.0.appearance.display.title must be shorter than or equal to 64 characters',
          },
        },
        { status: 400 },
      ),
    )
    .mockResolvedValueOnce(Response.json({}));
  vi.stubGlobal('fetch', fetcher);
  render(
    <CampaignLandingEditor
      campaign={campaign}
      canWrite
      view="placements"
      editor={{
        revision: 1,
        landing: {
          slug: campaign.slug,
          title: campaign.name,
          story: 'معرفی',
          seoMode: 'TEMPORARY',
          collectionMode: 'FILTERED',
          filters: {},
          manualProductSlugs: [],
          placements: [{ slot: 'CATALOG', priority: 0 }],
        },
      }}
    />,
  );
  const priority = screen.getByRole('textbox', { name: 'اولویت' });
  const title = screen.getByRole('textbox', { name: 'عنوان بنر' });
  for (const field of [priority, title])
    Object.defineProperty(field, 'scrollIntoView', { value: vi.fn() });
  const link = screen.getByRole('textbox', { name: 'مسیر دکمه' });
  expect(link).toHaveAttribute('readonly');
  expect(link).toHaveValue('/campaigns/fixture-winter');
  fireEvent.change(priority, { target: { value: '۱۰۱' } });
  const save = screen.getByRole('button', { name: 'ذخیرهٔ جایگاه‌ها' });
  fireEvent.click(save);
  expect(await screen.findByText('اولویت باید عدد صحیحی از ۰ تا ۱۰۰ باشد.')).toBeVisible();
  expect(fetcher).not.toHaveBeenCalled();
  await waitFor(() => expect(priority).toHaveFocus());
  fireEvent.change(priority, { target: { value: '۱۰' } });
  fireEvent.change(title, { target: { value: 'عنوان آزمایشی' } });
  fireEvent.change(screen.getByRole('textbox', { name: 'متن دکمه' }), {
    target: { value: 'دیدن جشنواره' },
  });
  fireEvent.click(save);
  await waitFor(() => expect(title).toHaveAttribute('aria-invalid', 'true'));
  expect(title).toHaveValue('عنوان آزمایشی');
  await waitFor(() => expect(title).toHaveFocus());
  fireEvent.change(title, { target: { value: 'عنوان اصلاح‌شده' } });
  fireEvent.click(save);
  await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(2));
  expect(JSON.parse(fetcher.mock.calls[1][1].body).placements[0]).toMatchObject({
    priority: 10,
    appearance: { display: { title: 'عنوان اصلاح‌شده', ctaPath: '/campaigns/fixture-winter' } },
  });
});
