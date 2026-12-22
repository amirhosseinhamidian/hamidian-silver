import { Injectable } from '@nestjs/common';
import { MarketRateSource, MarketRateSymbol } from '../../../generated/prisma/enums';

type ProviderSource = Exclude<MarketRateSource, 'MANUAL'>;
export type ProviderRate = {
  symbol: MarketRateSymbol;
  source: ProviderSource;
  amountToman: bigint;
  observedAt: Date;
};

type Provider = {
  source: ProviderSource;
  url: string;
  parse: (body: unknown) => ProviderRate[];
};

const nerkharaSymbols = {
  usd: 'USD',
  'gold-18k': 'GOLD_18',
  'gold-24k': 'GOLD_24',
  'silver-999': 'SILVER_999',
  'coin-emami': 'COIN_EMAMI',
  'coin-bahar-azadi': 'COIN_BAHAR',
  'coin-half': 'COIN_HALF',
  'coin-quarter': 'COIN_QUARTER',
} satisfies Record<string, MarketRateSymbol>;

const providers: Provider[] = [
  {
    source: 'NERKHARA',
    url: 'https://nerkhara.com/api/v1/latest.json',
    parse: nerkharaRates,
  },
  {
    source: 'GTA_SILVER',
    url: 'https://gtasilver.com/api/silver-price',
    parse: gtaRates,
  },
];

@Injectable()
export class MarketRateProviders {
  async read() {
    const results = await Promise.allSettled(
      providers.map(async ({ url, parse }) => {
        const response = await fetch(url, {
          headers: { Accept: 'application/json' },
          redirect: 'error',
          signal: AbortSignal.timeout(4500),
        });
        if (!response.ok) throw new Error('Market rate provider returned an error');
        const rates = parse(await response.json());
        if (!rates.length) throw new Error('Market rate provider returned no valid rates');
        return rates;
      }),
    );

    return {
      rates: results.flatMap((result) => (result.status === 'fulfilled' ? result.value : [])),
      failed: providers
        .filter((_, index) => results[index].status === 'rejected')
        .map(({ source }) => source),
    };
  }
}

function nerkharaRates(body: unknown) {
  const data = object(body);
  if (data?.api !== 'nerkhara/v1' || !Array.isArray(data.items)) return [];
  const items = data.items.map(object);
  return Object.entries(nerkharaSymbols).flatMap(([slug, symbol]) => {
    const matches = items.filter((item) => item?.id === slug);
    const item = matches[0];
    if (matches.length !== 1 || !item || item.unit !== 'IRT' || item.stale !== false) return [];
    const timestamp = typeof item.updated_utc === 'string' ? item.updated_utc : '';
    const utc = timestamp.endsWith('Z') ? timestamp : timestamp + 'Z';
    return quote(symbol, 'NERKHARA', item.price, utc);
  });
}

function gtaRates(body: unknown) {
  const data = object(body);
  const prices = object(data?.prices);
  if (data?.ok !== true || data.currency !== 'IRT' || !prices) return [];
  return [
    ...quote('SILVER_990', 'GTA_SILVER', prices.gram_990, data.updated_at),
    ...quote('SILVER_925', 'GTA_SILVER', prices.gram_925, data.updated_at),
  ];
}

function quote(
  symbol: MarketRateSymbol,
  source: ProviderSource,
  price: unknown,
  timestamp: unknown,
): ProviderRate[] {
  if (typeof price !== 'number' || !Number.isSafeInteger(Math.round(price)) || price < 1) return [];
  if (
    typeof timestamp !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?(Z|[+-]\d{2}:\d{2})$/.test(timestamp)
  )
    return [];
  const observedAt = new Date(timestamp);
  if (!Number.isFinite(+observedAt) || observedAt > new Date()) return [];
  return [{ symbol, source, amountToman: BigInt(Math.round(price)), observedAt }];
}

function object(value: unknown): Record<string, unknown> | undefined {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
}
