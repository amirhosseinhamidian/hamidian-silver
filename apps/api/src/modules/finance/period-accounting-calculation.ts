import { OrderChannel } from '../../generated/prisma/enums';
import type {
  AccountingAmountDto,
  AccountingPeriodLineDto,
  AccountingPeriodReportDto,
  AccountingPeriodTotalsDto,
} from './dto/period-accounting.dto';

export const orderChannels = Object.values(OrderChannel);
export const unallocated = 'UNALLOCATED';
export const incompleteProfit: AccountingAmountDto = { amountToman: null, quality: 'INCOMPLETE' };
export type Component =
  'SALE' | 'SHIPPING' | 'COST' | 'ESTIMATED_COST' | 'OPERATING' | 'TAX' | 'ESTIMATED_TAX';

export type PeriodSource = {
  component: Component;
  source: string;
  channel: OrderChannel | null;
  amount: bigint;
};

type Weights = Partial<Record<OrderChannel, bigint>>;
export type PeriodWeight = { source: string; basis: string; weights: Weights };
type Amounts = Partial<Record<Component, bigint>>;

export function allocatePeriodAmounts(
  sources: PeriodSource[],
  approved: PeriodWeight[],
  inferred: PeriodWeight[],
) {
  const sales: Weights = {};
  for (const { component, channel, amount } of sources) {
    if (channel && (component === 'SALE' || component === 'SHIPPING')) {
      sales[channel] = (sales[channel] ?? 0n) + amount;
    }
  }
  const positiveSales = Object.fromEntries(
    Object.entries(sales).filter(([, amount]) => amount > 0n),
  );
  const explicit = new Map(approved.map((option) => [option.source, option]));
  const automatic = new Map(inferred.map((option) => [option.source, option]));
  const totals = new Map<string, Amounts>(
    [...orderChannels, unallocated, 'TOTAL'].map((key) => [key, {}]),
  );
  const allocations: AccountingPeriodLineDto[] = [];
  const add = (key: string, component: Component, amount: bigint) => {
    const values = totals.get(key)!;
    values[component] = (values[component] ?? 0n) + amount;
  };

  for (const { channel, component, source, amount } of sources) {
    add('TOTAL', component, amount);
    if (!amount) continue;
    const rule = explicit.get(source) ?? automatic.get(source);
    const basis = channel ? 'DIRECT' : rule?.basis;
    const weights = rule?.basis === 'NET_SALES' ? positiveSales : (rule?.weights ?? {});
    const portions = channel ? [[channel, amount] as const] : distribute(amount, weights);
    const rows = portions.length ? portions : [[unallocated, amount] as const];
    for (const [bucket, value] of rows) {
      if (!value) continue;
      add(bucket, component, value);
      if (component !== 'SALE' && component !== 'SHIPPING') {
        allocations.push({
          source,
          component,
          channel: bucket,
          basis: bucket === unallocated ? 'UNALLOCATED' : (basis ?? 'UNALLOCATED'),
          amountToman: String(value),
        });
      }
    }
  }
  return { allocations, totals, combined: totals.get('TOTAL')! };
}

function distribute(value: bigint, weights: Weights): [OrderChannel, bigint][] {
  const positive = orderChannels.filter((channel) => (weights[channel] ?? 0n) > 0n);
  if (!positive.length) return [];
  const total = positive.reduce((sum, channel) => sum + weights[channel]!, 0n);
  const absolute = value < 0n ? -value : value;
  const shares = positive.map((channel) => {
    const scaled = absolute * weights[channel]!;
    return { channel, amount: scaled / total, remainder: scaled % total };
  });
  shares.sort((a, b) => (a.remainder === b.remainder ? 0 : a.remainder > b.remainder ? -1 : 1));
  const left = Number(absolute - shares.reduce((sum, row) => sum + row.amount, 0n));
  return shares.map((row, index) => [
    row.channel,
    (row.amount + (index < left ? 1n : 0n)) * (value < 0n ? -1n : 1n),
  ]);
}

export function periodTotals(
  channel: string,
  amounts: Amounts,
  costQuality: AccountingAmountDto['quality'],
  taxQuality: AccountingAmountDto['quality'],
): AccountingPeriodTotalsDto {
  const revenue = (amounts.SALE ?? 0n) + (amounts.SHIPPING ?? 0n);
  const known = amounts.COST ?? 0n;
  const estimated = amounts.ESTIMATED_COST ?? 0n;
  const operating = amounts.OPERATING ?? 0n;
  const tax = amounts.TAX ?? 0n;
  const gross = revenue - known - (costQuality === 'ESTIMATED' ? estimated : 0n);
  const beforeTax = gross - operating;
  const afterTax = beforeTax - (taxQuality === 'ESTIMATED' ? (amounts.ESTIMATED_TAX ?? 0n) : tax);
  const show = (sum: bigint, quality: AccountingAmountDto['quality']): AccountingAmountDto => ({
    amountToman: quality === 'INCOMPLETE' ? null : String(sum),
    quality,
  });
  return {
    channel,
    netRevenueToman: String(revenue),
    knownCostToman: String(known),
    estimatedCostToman: String(estimated),
    operatingExpenseToman: String(operating),
    confirmedIncomeTaxToman: String(tax),
    grossProfit: show(gross, costQuality),
    beforeTax: show(beforeTax, costQuality),
    afterTax: show(
      afterTax,
      costQuality === 'INCOMPLETE' || taxQuality === 'INCOMPLETE'
        ? 'INCOMPLETE'
        : costQuality === 'ESTIMATED' || taxQuality === 'ESTIMATED'
          ? 'ESTIMATED'
          : 'KNOWN',
    ),
  };
}

export function combineMonthlyPerformance(months: AccountingPeriodReportDto[]) {
  const channels = new Map<string, AccountingPeriodTotalsDto[]>();
  const allocations = new Map<string, AccountingPeriodLineDto>();
  const checks = new Map<string, number>();
  for (const month of months) {
    for (const row of month.channels) {
      const rows = channels.get(row.channel) ?? [];
      rows.push(row);
      channels.set(row.channel, rows);
    }
    for (const row of month.allocations) {
      const key = JSON.stringify([row.source, row.channel, row.component, row.basis]);
      const prior = allocations.get(key);
      allocations.set(key, {
        ...row,
        amountToman: String(BigInt(prior?.amountToman ?? '0') + BigInt(row.amountToman)),
      });
    }
    for (const { code, count } of month.checks) {
      const previous = checks.get(code) ?? 0;
      checks.set(code, code === 'OPENING' ? Math.max(previous, count) : previous + count);
    }
  }
  return {
    salesToman: sumToman(months.map((month) => month.salesToman)),
    shippingToman: sumToman(months.map((month) => month.shippingToman)),
    estimatedIncomeTaxToman: sumToman(months.map((month) => month.estimatedIncomeTaxToman)),
    total: sumPeriodTotals(
      'TOTAL',
      months.map((month) => month.total),
    ),
    channels: [...channels].map(([channel, rows]) => sumPeriodTotals(channel, rows)),
    allocations: [...allocations.values()],
    sourceLabels: Object.assign({}, ...months.map((month) => month.sourceLabels)),
    checks: [...checks].map(([code, count]) => ({ code, count })),
  };
}

function sumPeriodTotals(
  channel: string,
  rows: AccountingPeriodTotalsDto[],
): AccountingPeriodTotalsDto {
  return {
    channel,
    netRevenueToman: sumToman(rows.map((row) => row.netRevenueToman)),
    knownCostToman: sumToman(rows.map((row) => row.knownCostToman)),
    estimatedCostToman: sumToman(rows.map((row) => row.estimatedCostToman)),
    operatingExpenseToman: sumToman(rows.map((row) => row.operatingExpenseToman)),
    confirmedIncomeTaxToman: sumToman(rows.map((row) => row.confirmedIncomeTaxToman)),
    grossProfit: sumProfit(rows.map((row) => row.grossProfit)),
    beforeTax: sumProfit(rows.map((row) => row.beforeTax)),
    afterTax: sumProfit(rows.map((row) => row.afterTax)),
  };
}

function sumToman(amounts: string[]) {
  return String(amounts.reduce((sum, amount) => sum + BigInt(amount), 0n));
}

function sumProfit(amounts: AccountingAmountDto[]): AccountingAmountDto {
  let amount = 0n;
  let quality: AccountingAmountDto['quality'] = 'KNOWN';
  for (const value of amounts) {
    if (value.quality === 'INCOMPLETE' || value.amountToman === null) return incompleteProfit;
    if (value.quality === 'ESTIMATED') quality = 'ESTIMATED';
    amount += BigInt(value.amountToman);
  }
  return { amountToman: String(amount), quality };
}
