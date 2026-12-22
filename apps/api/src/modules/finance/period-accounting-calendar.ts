import { day } from './finance-movement';

const dayMillis = 86_400_000;
const persianDay = new Intl.DateTimeFormat('en-u-ca-persian-nu-latn', {
  day: 'numeric',
  timeZone: 'UTC',
});

export function accountingMonth(value: string) {
  const date = day(value);
  const start = new Date(+date - (Number(persianDay.format(date)) - 1) * dayMillis);
  let end = new Date(+start + 29 * dayMillis);
  while (persianDay.format(end) !== '1') end = new Date(+end + dayMillis);
  return { start, end, last: new Date(+end - dayMillis) };
}
