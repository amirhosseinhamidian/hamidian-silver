import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { MarketRatesProvider, SidebarMarketRates, type MarketRate } from './market-rates';

const fixture: MarketRate[] = [
  { symbol: 'USD', unit: 'DOLLAR', status: 'UNAVAILABLE', snapshot: null },
  {
    symbol: 'SILVER_925',
    unit: 'GRAM',
    status: 'MANUAL',
    snapshot: {
      id: 'fixture',
      source: 'MANUAL',
      amountToman: '12000',
      reason: 'fixture',
      observedAt: '2026-06-01T00:00:00Z',
      recordedAt: '2026-06-01T00:00:00Z',
    },
  },
];

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('rotates without fetches and shares one read for both sidebar presentations', async () => {
  vi.useFakeTimers();
  const fetch = vi.fn(async () => Response.json(fixture));
  vi.stubGlobal('fetch', fetch);
  render(
    <MarketRatesProvider enabled>
      <SidebarMarketRates />
      <SidebarMarketRates />
    </MarketRatesProvider>,
  );
  await act(async () => vi.advanceTimersByTimeAsync(1));
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(screen.getAllByText('نرخ نامشخص')).toHaveLength(2);
  await act(async () => vi.advanceTimersByTimeAsync(5000));
  expect(screen.getAllByText('۱۲٬۰۰۰', { exact: true })).toHaveLength(2);
  expect(fetch).toHaveBeenCalledTimes(1);
  const region = screen.getAllByRole('region', { name: 'نرخ بازار' })[0];
  const first = within(region);
  expect(first.getByText('نقرهٔ ۹۲۵', { exact: true })).toBeVisible();
  const history = first.getByRole('link', { name: 'نرخ‌ها و سابقه' });
  expect(history).toHaveAttribute('href', '/finance/market-rates');
  expect(history).toHaveAccessibleDescription('نرخ‌ها و سابقه');
  fireEvent.click(first.getByRole('button', { name: 'توقف چرخش' }));
  await act(async () => vi.advanceTimersByTimeAsync(5000));
  expect(first.getByText('۱۲٬۰۰۰', { exact: true })).toBeVisible();
  expect(screen.getByText('نرخ نامشخص')).toBeVisible();
  const resume = first.getByRole('button', { name: 'ادامهٔ چرخش' });
  expect(resume).toHaveAccessibleDescription('ادامهٔ چرخش');
  fireEvent.click(resume);
  await act(async () => vi.advanceTimersByTimeAsync(5000));
  expect(first.getByText('نرخ نامشخص')).toBeVisible();
  expect(fetch).toHaveBeenCalledTimes(1);
});

it.each([
  ['USD', 'DOLLAR', 'usd'],
  ['GOLD_18', 'GRAM', 'gold'],
  ['GOLD_24', 'GRAM', 'gold'],
  ['SILVER_999', 'GRAM', 'silver'],
  ['SILVER_990', 'GRAM', 'silver'],
  ['SILVER_925', 'GRAM', 'silver'],
  ['COIN_EMAMI', 'COIN', 'coin'],
  ['COIN_BAHAR', 'COIN', 'coin'],
  ['COIN_HALF', 'COIN', 'coin'],
  ['COIN_QUARTER', 'COIN', 'coin'],
] as const)('shows the %s asset icon when its rate is unavailable', async (symbol, unit, asset) => {
  const unavailable: MarketRate = { symbol, unit, status: 'UNAVAILABLE', snapshot: null };
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => Response.json([unavailable])),
  );
  const { container } = render(
    <MarketRatesProvider enabled>
      <SidebarMarketRates />
    </MarketRatesProvider>,
  );

  expect(await screen.findByText('نرخ نامشخص')).toBeVisible();
  const icon = container.querySelector(`svg[data-market-asset="${asset}"]`);
  expect(icon).toBeVisible();
  expect(icon).toHaveAttribute('aria-hidden', 'true');
  expect(icon).toHaveAttribute('focusable', 'false');
});

it('retains the last asset and amount after a refresh fails', async () => {
  vi.useFakeTimers();
  vi.stubGlobal(
    'fetch',
    vi
      .fn()
      .mockResolvedValueOnce(Response.json([fixture[1]]))
      .mockRejectedValue(new Error('offline')),
  );
  const { container } = render(
    <MarketRatesProvider enabled>
      <SidebarMarketRates />
    </MarketRatesProvider>,
  );
  await act(async () => vi.advanceTimersByTimeAsync(5 * 60_000));

  expect(screen.getByText('۱۲٬۰۰۰', { exact: true })).toBeVisible();
  expect(container.querySelector('svg[data-market-asset="silver"]')).toBeVisible();
  expect(screen.getByText(/نقرهٔ ۹۲۵ · قدیمی/)).toBeInTheDocument();
});

it('skips requests when the panel is disabled', async () => {
  vi.useFakeTimers();
  const fetch = vi.fn();
  vi.stubGlobal('fetch', fetch);
  render(
    <MarketRatesProvider enabled={false}>
      <SidebarMarketRates />
    </MarketRatesProvider>,
  );
  await act(async () => vi.advanceTimersByTimeAsync(5000));
  expect(screen.queryByRole('region', { name: 'نرخ بازار' })).not.toBeInTheDocument();
  expect(fetch).not.toHaveBeenCalled();
});
