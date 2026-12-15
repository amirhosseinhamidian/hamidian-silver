import { createQuoteToken, matchesQuote, parseQuoteToken } from './promotion-quote';

it.each([1, 2] as const)('checks the binding and expiration of quote version %i', (version) => {
  const secret = 'local-test-key';
  const now = new Date('2026-12-15T10:00:00Z');
  const binding = {
    customerId: 'owner',
    items: [{ quantity: 2, baseToman: 500, discountToman: 100 }],
  };
  const { quoteToken, expiresAt } = createQuoteToken(secret, null, binding, now, version);
  const quote = parseQuoteToken(quoteToken)!;
  expect(quote.version).toBe(version);
  expect(matchesQuote(secret, quote, binding, now)).toBe(true);
  expect(matchesQuote(secret, quote, { ...binding, customerId: 'other' }, now)).toBe(false);
  expect(matchesQuote(secret, quote, binding, new Date(expiresAt))).toBe(false);
  const changedVersion = parseQuoteToken(version === 1 ? `v2.${quoteToken}` : quoteToken.slice(3))!;
  expect(matchesQuote(secret, changedVersion, binding, now)).toBe(false);
});
