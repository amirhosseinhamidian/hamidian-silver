import { describe, expect, it } from 'vitest';

import {
  giftFinderFilters,
  parseGiftFinderRequest,
  readGiftBudget,
  validGiftFinderChoices,
  withinGiftBudget,
} from './gift-finder';

describe('gift finder requests', () => {
  it('uses the original attribute for old choices and does not infer a mapping', () => {
    const request = { budget: 5_000_000, page: 1 };
    expect(giftFinderFilters({ ...request, recipient: 'women' }).attributes).toEqual([
      { code: 'intended-for', values: ['women'] },
    ]);
    const current = parseGiftFinderRequest({ ...request, recipient: 'recipient:mother' });
    expect(current && giftFinderFilters(current).attributes).toEqual([
      { code: 'gift-recipient', values: ['mother'] },
    ]);
  });

  it('uses the same budget bounds for a managed band and rejects a reversed range', () => {
    const request = { budget: 5_000_000, minBudget: 3_000_000, page: 1 };
    expect(parseGiftFinderRequest({ ...request, minBudget: 6_000_000 })).toBeNull();
    expect(giftFinderFilters(request)).toMatchObject({
      minPriceToman: 3_000_000,
      maxPriceToman: 5_000_000,
    });
    expect(
      withinGiftBudget(
        {
          salePriceToman: 2_500_000,
          availableQuantity: 1,
          isAvailable: true,
        },
        request.budget,
        request.minBudget,
      ),
    ).toBe(false);
  });

  it('accepts configured options without product counts and rejects unavailable or out-of-category choices', () => {
    const options = {
      recipient: [{ value: 'mother', label: 'مادر' }],
      occasion: [],
      category: [
        { value: 'ring', label: 'انگشتر', categoryId: 'ring-category' },
        { value: 'watch', label: 'ساعت', categoryId: 'watch-category' },
      ],
      style: [{ value: 'minimal', label: 'مینیمال', categoryIds: ['ring-category'] }],
    };
    const request = {
      budget: 5_000_000,
      page: 1,
      recipient: 'mother',
      category: 'ring',
      style: 'minimal',
    };
    expect(validGiftFinderChoices(request, options)).toBe(true);
    expect(validGiftFinderChoices({ ...request, recipient: 'disabled' }, options)).toBe(false);
    expect(validGiftFinderChoices({ ...request, category: 'watch' }, options)).toBe(false);
  });

  it('accepts whole toman in local digits and rejects out-of-range values', () => {
    expect(readGiftBudget('۱٬۲۵۰٬۰۰۰')).toBe(1_250_000);
    expect(readGiftBudget('٧٥٠,٠٠٠')).toBe(750_000);
    expect(readGiftBudget('۱٫۵')).toBeNull();
    expect(readGiftBudget('۰')).toBeNull();
    expect(readGiftBudget('2147483648')).toBeNull();
  });

  it('uses the catalog registry codes, commercial sort and in-stock variant budget', () => {
    const input = parseGiftFinderRequest({
      budget: 750_000,
      page: 1,
      occasion: 'birthday',
      recipient: 'women',
      style: 'minimal',
      category: 'rings',
    });
    expect(input && giftFinderFilters(input)).toMatchObject({
      page: 1,
      sort: 'featured',
      availability: 'in-stock',
      checkoutStockOnly: true,
      minPriceToman: 1,
      maxPriceToman: 750_000,
      categories: ['rings'],
      attributes: [
        { code: 'gift-occasion', values: ['birthday'] },
        { code: 'intended-for', values: ['women'] },
        { code: 'gift-style', values: ['minimal'] },
      ],
    });
    expect(parseGiftFinderRequest({ budget: 750_000, page: 1, recipient: ['women'] })).toBeNull();
    expect(
      parseGiftFinderRequest({ budget: 750_000, page: 1, availability: 'out-of-stock' }),
    ).toBeNull();
  });

  it('checks the matching available price independently of the card default price', () => {
    const product = {
      isAvailable: true,
      availableQuantity: 1,
      salePriceToman: 600_000,
      defaultSalePriceToman: 900_000,
    };
    expect(withinGiftBudget(product, 600_000)).toBe(true);
    expect(withinGiftBudget({ ...product, availableQuantity: 0 }, 600_000)).toBe(false);
    expect(withinGiftBudget({ ...product, salePriceToman: null }, 600_000)).toBe(false);
    expect(withinGiftBudget(product, 599_999)).toBe(false);
  });
});
