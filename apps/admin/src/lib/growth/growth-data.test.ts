import { expect, it, vi } from 'vitest';

const get = vi.hoisted(() => vi.fn());
vi.mock('server-only', () => ({}));
vi.mock('next/headers', () => ({ cookies: async () => ({ get: () => ({ value: 'session' }) }) }));
vi.mock('@/lib/auth/server-api', () => ({ createAdminApiClient: () => ({ GET: get }) }));

import { loadCampaignPerformance } from './growth-data';
import { parseGrowthFilters } from './growth-report';

it('sends only campaign performance filters and preserves an explicit zero cost', async () => {
  const data = { budget: { lifetimeMediaSpendToman: 0 } };
  get.mockResolvedValueOnce({ data, response: { status: 200 } });
  const filters = parseGrowthFilters(
    { source: 'google', medium: 'organic', compare: '1' },
    new Date('2026-12-15T12:00:00Z'),
  );
  await expect(loadCampaignPerformance('marketing-demo', filters)).resolves.toEqual({
    report: data,
    status: 200,
  });
  expect(get).toHaveBeenCalledExactlyOnceWith(
    '/api/v1/growth-attribution/dashboard/campaigns/{campaignId}',
    {
      params: {
        path: { campaignId: 'marketing-demo' },
        query: { from: '2026-11-16', to: '2026-12-15', page: 1, contentPage: undefined },
      },
      cache: 'no-store',
    },
  );
});

it('preserves a missing cost and reports a failed request separately', async () => {
  const data = { budget: { lifetimeMediaSpendToman: null } };
  const filters = { from: '2026-12-01', to: '2026-12-15', page: 1 };
  get
    .mockResolvedValueOnce({ data, response: { status: 200 } })
    .mockResolvedValueOnce({ response: { status: 500 } });

  await expect(loadCampaignPerformance('marketing-demo', filters)).resolves.toEqual({
    report: data,
    status: 200,
  });
  await expect(loadCampaignPerformance('marketing-demo', filters)).resolves.toEqual({
    report: null,
    status: 500,
  });
});
