import { Prisma } from '../../generated/prisma/client';
import type {
  AccountingAmountDto,
  FinanceDashboardActivityDto,
  FinanceDashboardDto,
} from './dto/period-accounting.dto';
import { cashFlow } from './finance-cash-flow.query';
import { isoDay } from './finance-movement';
import { accountingMonth } from './period-accounting-calendar';
import { recognizedRevenue } from './period-accounting-report';

const dayMillis = 86_400_000;
export const incompleteProfit: AccountingAmountDto = { amountToman: null, quality: 'INCOMPLETE' };

export function dashboardWindows(from: Date, to: Date) {
  const length = (+to - +from) / dayMillis + 1;
  const completeMonths =
    +accountingMonth(isoDay(from)).start === +from && +accountingMonth(isoDay(to)).last === +to;
  const interval = completeMonths || length > 62 ? 'MONTH' : length > 31 ? 'WEEK' : 'DAY';
  const windows = [];
  let start = from;
  while (start <= to) {
    const next =
      interval === 'MONTH'
        ? accountingMonth(isoDay(start)).end
        : new Date(
            +start + (interval === 'DAY' ? 1 : 7 - ((start.getUTCDay() + 1) % 7)) * dayMillis,
          );
    const end = new Date(Math.min(+next - dayMillis, +to));
    windows.push({ from: start, to: end });
    start = next;
  }
  return { interval, windows } as const;
}

export function sumCoveredProfits(values: AccountingAmountDto[]): AccountingAmountDto {
  if (!values.length || values.some((value) => value.amountToman === null)) return incompleteProfit;
  return {
    amountToman: String(values.reduce((sum, value) => sum + BigInt(value.amountToman!), 0n)),
    quality: values.some(({ quality }) => quality === 'ESTIMATED') ? 'ESTIMATED' : 'KNOWN',
  };
}

export async function dashboardSeries(
  tx: Prisma.TransactionClient,
  from: Date,
  to: Date,
  windows: ReturnType<typeof dashboardWindows>['windows'],
  monthlyProfit: (from: Date, to: Date) => Promise<AccountingAmountDto>,
): Promise<Pick<FinanceDashboardDto, 'trend' | 'activity'>> {
  const query = { from: isoDay(from), to: isoDay(to) };
  const sales = await tx.$queryRaw<{ day: string; amount: string }[]>`
    SELECT to_char(e."effectiveAt" AT TIME ZONE 'Asia/Tehran', 'YYYY-MM-DD') AS day,
      SUM(CASE p.side WHEN 'CREDIT' THEN p."amountToman" ELSE -p."amountToman" END)::text AS amount
    FROM finance_journal_events e JOIN finance_journal_postings p ON p."eventId" = e.id
    WHERE ${recognizedRevenue}
      AND e."effectiveAt" >= (${query.from}::date::timestamp AT TIME ZONE 'Asia/Tehran')
      AND e."effectiveAt" < ((${query.to}::date + 1)::timestamp AT TIME ZONE 'Asia/Tehran')
    GROUP BY 1 ORDER BY 1
  `;
  const activity = await tx.$queryRaw<FinanceDashboardActivityDto[]>`
    ${cashFlow(query, [])}
    SELECT id, source, title, day, amount::text AS "amountToman"
    FROM cash WHERE status = 'CONFIRMED'
    ORDER BY day DESC, "recordedAt" DESC NULLS LAST, source, id LIMIT 8
  `;
  let index = 0;
  const trend = [];
  for (const window of windows) {
    const end = isoDay(window.to);
    let sum: bigint | null = null;
    while (index < sales.length && sales[index].day <= end) {
      sum = (sum ?? 0n) + BigInt(sales[index].amount);
      index++;
    }
    trend.push({
      from: isoDay(window.from),
      to: end,
      salesToman: sum === null ? null : String(sum),
      beforeTax: await monthlyProfit(window.from, window.to),
    });
  }
  return { trend, activity };
}
