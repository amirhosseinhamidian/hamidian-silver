import { expect, it } from 'vitest';
import { walletDirectoryCsv } from './wallet-operations';

it('exports the selected page with exact amounts and quotes spreadsheet formula prefixes', () => {
  const csv = walletDirectoryCsv([
    {
      id: 'customer-example',
      firstName: '=1+1',
      lastName: '«نمونه»',
      phone: '+989120000000',
      availableToman: 1234567,
      pendingToman: 0,
      reservedToman: 10000,
      expiringToman: 0,
      needsReview: false,
    },
  ]);
  expect(csv.startsWith('\ufeff')).toBe(true);
  expect(csv.split('\r\n')).toHaveLength(2);
  expect(csv).toContain(`"'=1+1 «نمونه»","'+989120000000","customer-example",1234567,0,10000,0`);
});
