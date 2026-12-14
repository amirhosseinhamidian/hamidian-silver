import { describe, expect, it } from 'vitest';
import { calculateProductPrice } from './product-price-calculator';

describe('product price calculator', () => {
  it.each([
    ['24.63', '1900000', 46_797_000],
    ['۲۴٫۶۳', '۱٬۹۰۰٬۰۰۰', 46_797_000],
    ['٣.١٢٥', '۱۰۰۰۰۴', 312_513],
    ['0.499', '1', 0],
    ['0.500', '1', 1],
    ['1', '2147483647', 2_147_483_647],
    ['0', '1900000', 0],
    ['3', '0', 0],
  ])('rounds %s g at %s exactly to %i', (weight, rate, amount) => {
    expect(calculateProductPrice(weight, rate).amount).toBe(amount);
  });

  it.each([
    ['', '1', undefined],
    ['2', '', undefined],
    ['1.2345', '20', 'weight'],
    ['-1.2', '20', 'weight'],
    ['1e2', '20', 'weight'],
    ['2', '5.1', 'rate'],
    ['2', '-5', 'rate'],
    ['2', '1,90', 'rate'],
  ])('rejects invalid or incomplete weight %s and rate %s', (weight, rate, error) => {
    const result = calculateProductPrice(weight, rate);
    expect(result.amount).toBeUndefined();
    if (error === 'weight' || error === 'rate') expect(result.errors[error]).toBeTruthy();
  });

  it('rejects a result past the signed integer ceiling after rounding', () => {
    expect(calculateProductPrice('1', '2147483648')).toMatchObject({
      overflow: expect.stringContaining('سقف'),
    });
    expect(calculateProductPrice('1.001', '2147483647').amount).toBeUndefined();
  });
});
