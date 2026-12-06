import { describe, expect, it } from 'vitest';

import { giftStyleOptions, parseGiftFinderRequest, readGiftBudget } from './gift-finder';

describe('gift finder requests', () => {
  it('accepts an empty request and explicit multi-select preferences with an open budget', () => {
    expect(parseGiftFinderRequest({})).toEqual({ page: 1 });
    const request = {
      minBudget: 600_000,
      categories: ['rings', 'bracelets'],
      styles: ['minimal', 'classic'],
      sort: 'price-asc',
      page: 2,
    };
    expect(parseGiftFinderRequest(request)).toEqual(request);
    expect(parseGiftFinderRequest({ ...request, category: 'rings' })).toBeNull();
    expect(parseGiftFinderRequest({ ...request, styles: ['minimal', 'minimal'] })).toBeNull();
  });

  it('preserves both recipient formats and accepts the current single-choice form', () => {
    expect(
      parseGiftFinderRequest({ recipient: 'women', category: 'rings', style: 'minimal' }),
    ).toEqual({
      page: 1,
      recipient: 'women',
      categories: ['rings'],
      styles: ['minimal'],
    });
    expect(parseGiftFinderRequest({ recipient: 'recipient:mother' })?.recipient).toBe(
      'recipient:mother',
    );
    expect(parseGiftFinderRequest({ categories: ['legacy category'] })?.categories).toEqual([
      'legacy category',
    ]);
  });

  it('rejects reversed budgets, unrecognized controls and out-of-range values', () => {
    expect(parseGiftFinderRequest({ minBudget: 6_000_000, budget: 5_000_000 })).toBeNull();
    expect(parseGiftFinderRequest({ minBudget: 5_000_000, budget: 5_000_000 })).toMatchObject({
      minBudget: 5_000_000,
      budget: 5_000_000,
    });
    for (const invalid of [
      { page: 1001 },
      { budget: '5000000' },
      { budget: null },
      { recipient: ['women'] },
      { categories: Array.from({ length: 17 }, (_, i) => `category-${i}`) },
      { styles: [''] },
      { availability: 'out-of-stock' },
      { sort: 'unsupported' },
    ]) {
      expect(parseGiftFinderRequest(invalid)).toBeNull();
    }
  });

  it('shows styles allowed for the selected category', () => {
    const options = {
      recipient: [],
      occasion: [],
      category: [
        { value: 'ring', label: 'انگشتر', categoryId: 'ring-category' },
        { value: 'watch', label: 'ساعت', categoryId: 'watch-category' },
      ],
      style: [{ value: 'minimal', label: 'مینیمال', categoryIds: ['ring-category'] }],
    };
    expect(giftStyleOptions(options, ['ring'])).toEqual(options.style);
    expect(giftStyleOptions(options, ['watch'])).toEqual([]);
    expect(giftStyleOptions(options, ['watch', 'ring'])).toEqual(options.style);
  });

  it('accepts whole toman in local digits and rejects out-of-range values', () => {
    expect(readGiftBudget('۱٬۲۵۰٬۰۰۰')).toBe(1_250_000);
    expect(readGiftBudget('٧٥٠,٠٠٠')).toBe(750_000);
    expect(readGiftBudget('۱٫۵')).toBeNull();
    expect(readGiftBudget('۰')).toBeNull();
    expect(readGiftBudget('2147483648')).toBeNull();
  });
});
