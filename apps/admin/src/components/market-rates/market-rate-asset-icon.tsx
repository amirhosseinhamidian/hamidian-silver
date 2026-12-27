import type { components } from '@hamidian/contracts';

type MarketRateSymbol = components['schemas']['MarketRateSymbol'];

function ingot(top: string, side: string, highlight: string) {
  return (
    <>
      <path d="M4 3.5h6l2.5 4.7h-11L4 3.5Z" fill={top} />
      <path d="M1.5 8.2h11v2.1a.7.7 0 0 1-.7.7H2.2a.7.7 0 0 1-.7-.7V8.2Z" fill={side} />
      <path d="M4.6 4.8h4.8M3 8.2h8" stroke={highlight} strokeWidth=".65" strokeLinecap="round" />
    </>
  );
}

const icons = {
  usd: {
    viewBox: '0 0 19 10',
    artwork: (
      <>
        <path d="M0 0h19v10H0z" fill="#fff" />
        <path
          d="M0 .38h19M0 1.92h19M0 3.46h19M0 5h19M0 6.54h19M0 8.08h19M0 9.62h19"
          stroke="#bd3449"
          strokeWidth=".77"
        />
        <path d="M0 0h7.6v5.39H0z" fill="#334c85" />
        <path
          d="M.8 .8h6M1.4 1.75h4.8M.8 2.7h6M1.4 3.65h4.8M.8 4.6h6"
          stroke="#fff"
          strokeWidth=".45"
          strokeDasharray=".1 1.1"
          strokeLinecap="round"
        />
      </>
    ),
  },
  silver: { viewBox: '0 0 14 14', artwork: ingot('#d8e2ed', '#8494aa', '#f4f8ff') },
  gold: { viewBox: '0 0 14 14', artwork: ingot('#f9ca63', '#b97a26', '#fff0bd') },
  coin: {
    viewBox: '0 0 14 14',
    artwork: (
      <>
        <circle cx="7" cy="7" r="5.6" fill="#f4c15b" stroke="#cb8d35" strokeWidth=".8" />
        <circle cx="7" cy="7" r="4" stroke="#ffe5a0" strokeWidth=".7" />
        <path d="m7 4.7 1.85 2.3L7 9.3 5.15 7 7 4.7Z" fill="#a9651c" />
      </>
    ),
  },
};

const assetBySymbol = {
  USD: 'usd',
  GOLD_18: 'gold',
  GOLD_24: 'gold',
  SILVER_999: 'silver',
  SILVER_990: 'silver',
  SILVER_925: 'silver',
  COIN_EMAMI: 'coin',
  COIN_BAHAR: 'coin',
  COIN_HALF: 'coin',
  COIN_QUARTER: 'coin',
} as const satisfies Record<MarketRateSymbol, keyof typeof icons>;

export function MarketRateAssetIcon({ symbol }: { symbol: MarketRateSymbol }) {
  const asset = assetBySymbol[symbol];
  const icon = icons[asset];
  if (!icon) return null;

  return (
    <svg
      aria-hidden="true"
      focusable="false"
      data-market-asset={asset}
      className="size-3.5 shrink-0"
      viewBox={icon.viewBox}
      fill="none"
    >
      {icon.artwork}
    </svg>
  );
}
