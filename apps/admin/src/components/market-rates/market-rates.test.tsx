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
  expect(screen.getAllByText(/۱۲٬۰۰۰ تومان/)).toHaveLength(2);
  expect(fetch).toHaveBeenCalledTimes(1);
  const first = within(screen.getAllByRole('region', { name: 'نرخ بازار' })[0]);
  fireEvent.click(first.getByRole('button', { name: 'توقف چرخش' }));
  await act(async () => vi.advanceTimersByTimeAsync(5000));
  expect(first.getByText(/۱۲٬۰۰۰ تومان/)).toBeVisible();
  expect(screen.getByText('نرخ نامشخص')).toBeVisible();
  expect(fetch).toHaveBeenCalledTimes(1);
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
