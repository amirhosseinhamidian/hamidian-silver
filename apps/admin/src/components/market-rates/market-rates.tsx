'use client';

import Link from 'next/link';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type { components } from '@hamidian/contracts';
import { AdminIcon } from '@/components/layout/admin-icon';
import { requestFinanceResource } from '@/lib/finance/resource-client';
import {
  formatAdminDateTime,
  formatAdminInteger,
  formatAdminToman,
} from '@/lib/presentation/formatters';
import { MarketRateAssetIcon } from './market-rate-asset-icon';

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
export const marketRateUnits = { DOLLAR: 'هر دلار', GRAM: 'هر گرم', COIN: 'هر عدد' };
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

const marketRateSources = {
  MANUAL: null,
  NERKHARA: { url: 'https://nerkhara.com/', title: 'نرخ‌آرا' },
  GTA_SILVER: { url: 'https://gtasilver.com/silver-price', title: 'GTA Silver' },
};

export function RateSource({
  source,
  className = 'underline underline-offset-2',
}: {
  source: MarketRateSnapshot['source'];
  className?: string;
}) {
  const link = marketRateSources[source];
  if (!link) return <>ثبت دستی</>;
  return (
    <a href={link.url} target="_blank" rel="noreferrer" className={className}>
      {link.title}
    </a>
  );
}

const marketRateAction =
  'grid size-7 shrink-0 place-items-center rounded text-slate-200 hover:bg-white/15 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-sky-300';
const marketRateHint =
  'invisible absolute inset-x-0 top-full z-20 mt-1 rounded-md bg-slate-950 px-2 py-1.5 text-center text-xs text-white shadow-lg group-hover:visible group-focus-within:visible';

export function SidebarMarketRates({ onNavigate }: { onNavigate?: () => void }) {
  const { enabled, rates, error } = useMarketRates();
  const id = useId();
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [hovering, setHovering] = useState(false);
  const [focused, setFocused] = useState(false);
  const count = rates?.length ?? 0;

  useEffect(() => {
    if (!enabled || paused || hovering || focused || count < 2) return;
    const timer = window.setInterval(() => {
      if (!document.hidden) setIndex((previous) => (previous + 1) % count);
    }, 5000);
    return () => window.clearInterval(timer);
  }, [count, enabled, focused, hovering, paused]);

  if (!enabled) return null;
  const rate = rates?.[index % count];
  const snapshot = rate?.snapshot;
  const source = snapshot && marketRateSources[snapshot.source];
  const rotationLabel = paused ? 'ادامهٔ چرخش' : 'توقف چرخش';
  const price = snapshot ? formatAdminInteger(Number(snapshot.amountToman)) : null;
  const displayRate = rate && (
    <span
      key={rate.symbol}
      className="grid min-w-0 motion-safe:animate-[admin-market-rate-in_200ms_ease-out]"
    >
      <span className="flex min-h-7 min-w-0 items-center gap-1.5 pe-15 font-semibold leading-tight">
        <MarketRateAssetIcon symbol={rate.symbol} />
        <span>{marketRateLabels[rate.symbol]}</span>
      </span>
      <span className="flex flex-wrap items-baseline gap-x-1.5 ps-5 leading-5">
        {price === null ? (
          'نرخ نامشخص'
        ) : (
          <>
            <bdi dir="ltr" className="text-sm font-bold tabular-nums text-white">
              {price}
            </bdi>
            <span>تومان</span>
          </>
        )}
      </span>
    </span>
  );
  return (
    <section
      aria-label="نرخ بازار"
      dir="rtl"
      className="relative grid min-h-15 w-58 max-w-full min-w-0 rounded-lg bg-white/10 px-2 py-1.5 text-xs text-slate-200"
      onPointerEnter={(event) => {
        if (event.pointerType === 'mouse') setHovering(true);
      }}
      onPointerLeave={() => setHovering(false)}
      onFocus={() => setFocused(true)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false);
      }}
    >
      {rate ? (
        <div className="group col-start-1 row-start-1 min-w-0">
          {source ? (
            <a
              aria-describedby={id + '-rate'}
              href={source.url}
              target="_blank"
              rel="noreferrer"
              className="block rounded focus-visible:outline-2 focus-visible:outline-sky-300"
            >
              {displayRate}
            </a>
          ) : (
            <span
              tabIndex={0}
              aria-describedby={id + '-rate'}
              className="block rounded focus-visible:outline-2 focus-visible:outline-sky-300"
            >
              {displayRate}
            </span>
          )}
          <span id={id + '-rate'} role="tooltip" className={marketRateHint}>
            {marketRateLabels[rate.symbol]} · {status[error ? 'STALE' : rate.status]}
            {snapshot && (
              <>
                {' · '}
                {formatAdminToman(Number(snapshot.amountToman))} {marketRateUnits[rate.unit]}
                {' · '}
                {source?.title ?? 'ثبت دستی'}
                {' · '}
                <time dateTime={snapshot.observedAt}>
                  {formatAdminDateTime(snapshot.observedAt)}
                </time>
              </>
            )}
          </span>
        </div>
      ) : (
        <p className="col-start-1 row-start-1 flex min-h-7 items-start pt-1 pe-8">
          {error ? 'دریافت نرخ ممکن نشد.' : 'در حال دریافت نرخ بازار…'}
        </p>
      )}
      <div className="col-start-1 row-start-1 flex items-center gap-px self-start justify-self-end">
        <div className="group shrink-0">
          <Link
            href={marketRatePage}
            onClick={onNavigate}
            aria-label="نرخ‌ها و سابقه"
            aria-describedby={id + '-history'}
            className={marketRateAction}
          >
            <AdminIcon name="chart" className="size-[13px]" />
          </Link>
          <span id={id + '-history'} role="tooltip" className={marketRateHint}>
            نرخ‌ها و سابقه
          </span>
        </div>
        {count > 1 && (
          <div className="group shrink-0">
            <button
              type="button"
              onClick={() => setPaused((value) => !value)}
              aria-label={rotationLabel}
              aria-describedby={id + '-rotation'}
              className={marketRateAction}
            >
              <AdminIcon name={paused ? 'play' : 'pause'} className="size-[13px]" />
            </button>
            <span id={id + '-rotation'} role="tooltip" className={marketRateHint}>
              {rotationLabel}
            </span>
          </div>
        )}
      </div>
    </section>
  );
}
