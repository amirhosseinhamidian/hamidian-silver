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

const marketRateSources = {
  MANUAL: null,
  NERKHARA: { url: 'https://nerkhara.com/', title: 'نرخ‌آرا' },
  GTA_SILVER: { url: 'https://gtasilver.com/silver-price', title: 'GTA Silver' },
};

export function RateSource({ source }: { source: MarketRateSnapshot['source'] }) {
  const link = marketRateSources[source];
  if (!link) return <>ثبت دستی</>;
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
  // Twelve digits plus grouping separators need a separate line inside the sidebar.
  const priceOnOwnLine = price !== null && price.length >= 15;
  const displayRate = rate && (
    <span
      key={rate.symbol}
      className="flex min-w-0 items-center gap-1 motion-safe:animate-[admin-market-rate-in_200ms_ease-out]"
    >
      <MarketRateAssetIcon symbol={rate.symbol} />
      <span
        className={priceOnOwnLine ? 'grid min-w-0 leading-snug' : 'flex min-w-0 items-baseline'}
      >
        <span className="flex min-w-0 items-baseline gap-1">
          <span className="min-w-0 truncate font-semibold">
            <span className={priceOnOwnLine ? undefined : 'me-1'}>
              {marketRateLabels[rate.symbol]}
            </span>
          </span>
          {priceOnOwnLine && <span className="shrink-0">تومان {units[rate.unit]}</span>}
        </span>
        {price === null ? (
          <span className="truncate">نرخ نامشخص</span>
        ) : (
          <span className="flex min-w-0 max-w-full shrink-0 items-baseline gap-1">
            <bdi dir="ltr" className="shrink-0 text-[0.78125rem] font-bold tabular-nums">
              {price}
            </bdi>
            {!priceOnOwnLine && <span className="truncate">تومان {units[rate.unit]}</span>}
          </span>
        )}
      </span>
    </span>
  );
  return (
    <section
      aria-label="نرخ بازار"
      className="relative flex h-10 w-58 max-w-full min-w-0 items-center gap-px rounded-lg bg-white/10 px-1.5 text-[0.6875rem] text-slate-200"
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
        <div className="group min-w-0 flex-1">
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
                {formatAdminToman(Number(snapshot.amountToman))} {units[rate.unit]}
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
        <p className="min-w-0 flex-1 truncate">
          {error ? 'دریافت نرخ ممکن نشد.' : 'در حال دریافت نرخ بازار…'}
        </p>
      )}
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
    </section>
  );
}
