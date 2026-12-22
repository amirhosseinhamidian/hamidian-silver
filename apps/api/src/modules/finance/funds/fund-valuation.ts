import type { Prisma } from '../../../generated/prisma/client';
import type { FundAsset } from '../../../generated/prisma/enums';
import { isoDay } from '../finance-movement';
import type { MarketRateDto } from '../market-rates/market-rates.dto';
import type { FinanceFundDto } from './finance-funds.dto';

export const fundRelations = {
  allocationRules: { orderBy: { sequence: 'desc' }, take: 1 },
  positions: { orderBy: { asset: 'asc' } },
  account: { select: { label: true, bank: { select: { bankName: true } } } },
} as const satisfies Prisma.FinanceFundInclude;
type Fund = Prisma.FinanceFundGetPayload<{ include: typeof fundRelations }>;
export const quantityScale = 1_000_000n;

export function fundAssetPrecision(asset: FundAsset) {
  if (asset === 'USD') return 2;
  return asset === 'TOMAN' || asset.startsWith('COIN_') ? 0 : 6;
}

type Position = Pick<Fund['positions'][number], 'asset' | 'quantity' | 'costBasisToman'>;

function valueHoldings(positions: Position[], rates: MarketRateDto[]) {
  const holding = positions.map((row) => {
    const quantity = parseQuantity(row.quantity);
    const quote = rates.find(({ symbol }) => symbol === row.asset);
    const rate = usableRate(quote);
    const value =
      quantity === 0n || row.asset === 'TOMAN'
        ? quantity
        : rate
          ? quantity * BigInt(rate.amountToman)
          : null;
    return { row, quantity, quote, value };
  });

  const knownValue = sumKnown(holding.map(({ value }) => value));
  const totalCost = sumKnown(holding.map(({ row }) => row.costBasisToman));
  const dollar = holding.find(({ row }) => row.asset === 'USD');
  const dollarsHeld = dollar?.quantity ?? 0n;
  const otherValue = sumKnown(
    holding.filter(({ row }) => row.asset !== 'USD').map(({ value }) => value),
  );
  const usdRate = usableRate(rates.find(({ symbol }) => symbol === 'USD'));
  // Round once at the API boundary. A native dollar holding remains known without an FX quote.
  const fx = usdRate ? BigInt(usdRate.amountToman) : null;
  const usdNumerator =
    otherValue === 0n
      ? dollarsHeld
      : otherValue !== null && fx
        ? otherValue + dollarsHeld * fx
        : null;
  const usdDenominator = otherValue === 0n ? 1n : fx;

  return {
    holding,
    knownValue,
    usdNumerator,
    usdDenominator,
    summary: {
      valueToman: wholeToman(knownValue),
      valueUsd:
        usdNumerator !== null && usdDenominator
          ? formatHundredths(round(usdNumerator * 100n, quantityScale * usdDenominator))
          : null,
      usdRate,
      costBasisToman: totalCost?.toString() ?? null,
      positions: holding.map(({ row, quote, value }) => ({
        asset: row.asset,
        quantity: row.quantity.toFixed(),
        costBasisToman: row.costBasisToman?.toString() ?? null,
        marketValueToman: wholeToman(value),
        rateStatus: quote?.status ?? null,
        rate: quote?.snapshot ?? null,
      })),
      changeToman:
        knownValue === null || totalCost === null
          ? null
          : (round(knownValue, quantityScale) - totalCost).toString(),
    },
  };
}

export function fundHoldings(positions: Position[], rates: MarketRateDto[]) {
  return valueHoldings(positions, rates).summary;
}

export function presentFund(fund: Fund, rates: MarketRateDto[]): FinanceFundDto {
  const valuation = valueHoldings(fund.positions, rates);
  const { holding, knownValue, usdNumerator, usdDenominator } = valuation;
  const goal =
    fund.goalAsset && fund.goalQuantity
      ? {
          asset: fund.goalAsset,
          quantity: fund.goalQuantity.toFixed(),
          date: fund.goalDate ? isoDay(fund.goalDate) : null,
        }
      : null;
  let progressPercent = null;
  if (goal) {
    const target = parseQuantity(goal.quantity);
    if (goal.asset === 'USD') {
      if (usdNumerator !== null && usdDenominator) {
        progressPercent = formatHundredths(round(usdNumerator * 10_000n, target * usdDenominator));
      }
    } else {
      const achieved =
        goal.asset === 'TOMAN'
          ? knownValue
          : (holding.find(({ row }) => row.asset === goal.asset)?.quantity ?? 0n);
      if (achieved !== null) progressPercent = formatHundredths(round(achieved * 10_000n, target));
    }
  }

  const rule = fund.allocationRules[0] ?? fund;
  return {
    id: fund.id,
    name: fund.name,
    description: fund.description,
    goal,
    progressPercent,
    allocationMode: rule.allocationMode,
    allocationValue: rule.allocationValue?.toFixed() ?? null,
    allocationActive: !fund.archivedAt && rule.allocationMode !== 'MANUAL',
    accountId: fund.accountId,
    accountLabel: fund.account
      ? (fund.account.label ?? fund.account.bank?.bankName ?? 'حساب مالی')
      : null,
    location: fund.location,
    ...valuation.summary,
    createdAt: fund.createdAt.toISOString(),
    archivedAt: fund.archivedAt?.toISOString() ?? null,
    archiveReason: fund.archiveReason,
  };
}

export function parseQuantity(value: Prisma.Decimal | string) {
  const [whole, fraction = ''] = (typeof value === 'string' ? value : value.toFixed()).split('.');
  return BigInt(whole + fraction.padEnd(6, '0'));
}

function usableRate(quote: MarketRateDto | undefined) {
  return quote?.status === 'FRESH' || quote?.status === 'MANUAL' ? quote.snapshot : null;
}

function sumKnown(values: (bigint | null)[]) {
  let sum = 0n;
  for (const value of values) {
    if (value === null) return null;
    sum += value;
  }
  return sum;
}

function round(numerator: bigint, denominator: bigint) {
  return (numerator + denominator / 2n) / denominator;
}

function wholeToman(value: bigint | null) {
  return value === null ? null : round(value, quantityScale).toString();
}

function formatHundredths(value: bigint) {
  const whole = value / 100n;
  const fraction = (value % 100n).toString().padStart(2, '0').replace(/0+$/, '');
  return fraction ? whole + '.' + fraction : whole.toString();
}
