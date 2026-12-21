import type { components } from '@hamidian/contracts';
import {
  calendarDayMilliseconds as oneDay,
  calendarMonth,
  calendarParts,
} from '@/lib/presentation/dual-calendar';

import { gregorian, type DateRange, type Preset } from '@/lib/finance/report-period';
export {
  periodRange,
  persianDay,
  presets,
  type DateRange,
  type Preset,
} from '@/lib/finance/report-period';

export type ReportRow = components['schemas']['SupplierTransferReportRowDto'];
export type ReportTotal = ReturnType<typeof total>;
function total() {
  return { paid: BigInt(0), returned: BigInt(0), count: 0, suppliers: new Set<string>() };
}

function add(target: ReportTotal, row: ReportRow) {
  target.paid += BigInt(row.paidToman);
  target.returned += BigInt(row.returnedToman);
  target.count += row.paymentCount;
  if (row.paymentCount) target.suppliers.add(row.supplierId);
}

export function summarize(rows: readonly ReportRow[], range: DateRange, preset: Preset) {
  const totals = total();
  const suppliers = new Map<string, { name: string; total: ReportTotal }>();
  const periods = new Map<string, { range: DateRange; total: ReportTotal }>();
  const span = (Date.parse(range.to) - Date.parse(range.from)) / oneDay;
  const unit =
    preset === 'annual' || preset === 'current' || span > 62
      ? 'month'
      : preset === 'monthly' && span >= 14
        ? 'week'
        : 'day';

  for (const row of rows) {
    add(totals, row);
    const supplier = suppliers.get(row.supplierId) ?? { name: row.supplierName, total: total() };
    add(supplier.total, row);
    suppliers.set(row.supplierId, supplier);
    const date = Date.parse(row.day);
    let from = date;
    let to = date;
    if (unit === 'month') {
      const { year, month } = calendarParts(date, 'persian');
      const current = calendarMonth('persian', year, month);
      if (current) {
        from = current.start;
        to = from + (current.length - 1) * oneDay;
      }
    } else if (unit === 'week') {
      from = date - ((new Date(date).getUTCDay() + 1) % 7) * oneDay;
      to = from + 6 * oneDay;
    }
    const key = gregorian(from);
    const period = periods.get(key) ?? {
      range: {
        from: key < range.from ? range.from : key,
        to: gregorian(to) > range.to ? range.to : gregorian(to),
      },
      total: total(),
    };
    add(period.total, row);
    periods.set(key, period);
  }

  return {
    totals,
    suppliers: [...suppliers.values()].sort((a, b) =>
      a.total.paid === b.total.paid
        ? a.name.localeCompare(b.name, 'fa')
        : a.total.paid > b.total.paid
          ? -1
          : 1,
    ),
    periods: [...periods.values()].sort((a, b) => a.range.from.localeCompare(b.range.from)),
  };
}

export function supplierReportCsv(rows: readonly ReportRow[], range: DateRange, preset: Preset) {
  const { periods, totals } = summarize(rows, range, preset);
  const values = (row: ReportTotal) => [
    row.count,
    row.suppliers.size,
    row.paid,
    row.returned,
    row.paid - row.returned,
  ];
  return (
    '\uFEFF' +
    [
      [
        'شروع (میلادی)',
        'پایان (میلادی)',
        'تعداد پرداخت‌ها',
        'تعداد تأمین‌کنندگان',
        'واریزی (تومان)',
        'برگشت (تومان)',
        'خالص (تومان)',
      ],
      ...periods.map((item) => [item.range.from, item.range.to, ...values(item.total)]),
      ['جمع کل', '', ...values(totals)],
    ]
      .map((row) => row.join(','))
      .join('\r\n')
  );
}
