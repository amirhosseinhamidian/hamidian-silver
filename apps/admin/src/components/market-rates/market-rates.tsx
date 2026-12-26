'use client';

import Link from 'next/link';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type { components } from '@hamidian/contracts';
import { requestFinanceResource } from '@/lib/finance/resource-client';
import { formatAdminDateTime, formatAdminToman } from '@/lib/presentation/formatters';

type Schemas = components['schemas'];
export type MarketRate = Schemas['MarketRateDto'];
export type MarketRateSnapshot = Schemas['MarketRateSnapshotDto'];

export const marketRateEndpoint = '/api/finance/market-rates';
export const marketRatePage = '/finance/market-rates';
export const marketRateLabels: Record<Schemas['MarketRateSymbol'], string> = {
  USD: 'دلار آمریکا',
  GOLD_18: 'طلای ۱۸ عیار',
  GOLD_24: 'طلای ۲۴ عیار',
  SILVER_999: 'نقرهٔ ۹۹۹',
  SILVER_990: 'نقرهٔ ۹۹۰',
  SILVER_925: 'نقرهٔ ۹۲۵',
  COIN_EMAMI: 'سکهٔ امامی',
  COIN_BAHAR: 'سکهٔ بهار آزادی',
  COIN_HALF: 'نیم‌سکه',
  COIN_QUARTER: 'ربع‌سکه',
};
const units = { DOLLAR: 'هر دلار', GRAM: 'هر گرم', COIN: 'هر عدد' };
const status = { FRESH: 'تازه', MANUAL: 'دستی', STALE: 'قدیمی', UNAVAILABLE: 'نامشخص' };

const MarketRatesContext = createContext<{
  enabled: boolean;
  rates: MarketRate[] | null;
  error: boolean;
  refresh: () => Promise<void>;
}>({ enabled: false, rates: null, error: false, refresh: async () => {} });

export function useMarketRates() {
  return useContext(MarketRatesContext);
}

export function MarketRatesProvider({
  enabled,
  children,
}: {
  enabled: boolean;
  children: ReactNode;
}) {
  const [rates, setRates] = useState<MarketRate[] | null>(null);
  const [error, setError] = useState(false);
  const request = useRef<Promise<void> | null>(null);
  const refresh = useCallback(async () => {
    if (!enabled) return;
    request.current ??= requestFinanceResource<MarketRate[]>(marketRateEndpoint)
      .then((value) => {
        setRates(value);
        setError(false);
      })
      .catch(() => {
        setError(true);
      })
      .finally(() => {
        request.current = null;
      });
    await request.current;
  }, [enabled]);

  useEffect(() => {
    if (!enabled) return;
    const timer = window.setTimeout(() => {
      void refresh();
    }, 0);
    const interval = window.setInterval(() => {
      if (!document.hidden) void refresh();
    }, 5 * 60_000);
    return () => {
      window.clearTimeout(timer);
      window.clearInterval(interval);
    };
  }, [enabled, refresh]);

  return (
    <MarketRatesContext.Provider value={{ enabled, rates, error, refresh }}>
      {children}
    </MarketRatesContext.Provider>
  );
}

export function RateSource({ source }: { source: MarketRateSnapshot['source'] }) {
  if (source === 'MANUAL') return <>ثبت دستی</>;
  const link =
    source === 'NERKHARA'
      ? { url: 'https://nerkhara.com/', title: 'نرخ‌آرا' }
      : { url: 'https://gtasilver.com/silver-price', title: 'GTA Silver' };
  return (
    <a href={link.url} target="_blank" rel="noreferrer" className="underline underline-offset-2">
      {link.title}
    </a>
  );
}

export function MarketRateValue({
  rate,
  connectionLost,
}: {
  rate: MarketRate;
  connectionLost: boolean;
}) {
  const snapshot = rate.snapshot;
  return (
    <>
      <span className="font-semibold">{marketRateLabels[rate.symbol]}</span>
      <span>
        {snapshot
          ? formatAdminToman(Number(snapshot.amountToman)) + ' · ' + units[rate.unit]
          : 'نرخ نامشخص'}
      </span>
      {snapshot && (
        <span className="text-[0.7rem]">
          {status[connectionLost ? 'STALE' : rate.status]}
          {connectionLost && snapshot.source === 'MANUAL' && ' · دستی'}
          {' · '}
          <RateSource source={snapshot.source} />
          {' · '}
          <time dateTime={snapshot.observedAt}>{formatAdminDateTime(snapshot.observedAt)}</time>
        </span>
      )}
    </>
  );
}

export function SidebarMarketRates({ onNavigate }: { onNavigate?: () => void }) {
  const { enabled, rates, error } = useMarketRates();
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [interacting, setInteracting] = useState(false);
  const count = rates?.length ?? 0;

  useEffect(() => {
    if (!enabled || paused || interacting || count < 2) return;
    const timer = window.setInterval(() => {
      if (!document.hidden) setIndex((previous) => (previous + 1) % count);
    }, 5000);
    return () => window.clearInterval(timer);
  }, [count, enabled, interacting, paused]);

  if (!enabled) return null;
  const rate = rates?.[index % count];
  return (
    <section
      aria-label="نرخ بازار"
      className="w-full rounded-lg bg-white/10 px-2 py-1.5 text-xs text-slate-200"
      onPointerEnter={(event) => {
        if (event.pointerType === 'mouse') setInteracting(true);
      }}
      onPointerLeave={(event) => {
        if (event.pointerType === 'mouse' && !event.currentTarget.contains(document.activeElement))
          setInteracting(false);
      }}
      onFocus={() => setInteracting(true)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setInteracting(false);
      }}
    >
      <div className="grid min-h-16 content-center overflow-hidden">
        {rate ? (
          <div
            key={rate.symbol}
            className="grid gap-0.5 motion-safe:animate-[admin-market-rate-in_200ms_ease-out]"
          >
            <MarketRateValue rate={rate} connectionLost={error} />
          </div>
        ) : (
          <p>{error ? 'دریافت نرخ ممکن نشد.' : 'در حال دریافت نرخ بازار…'}</p>
        )}
      </div>
      <div className="mt-1 flex justify-center gap-3">
        <Link href={marketRatePage} onClick={onNavigate} className="underline underline-offset-2">
          نرخ‌ها و سابقه
        </Link>
        {count > 1 && (
          <button
            type="button"
            onClick={() => setPaused((value) => !value)}
            className="underline underline-offset-2"
          >
            {paused ? 'ادامهٔ چرخش' : 'توقف چرخش'}
          </button>
        )}
      </div>
    </section>
  );
}
