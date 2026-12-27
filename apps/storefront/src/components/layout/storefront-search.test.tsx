import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { StorefrontSearch } from '@/components/layout/storefront-search';

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function mockSearchFetch(suggestions: (url: string, init?: RequestInit) => unknown) {
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) =>
    url === '/api/catalog/search/discovery'
      ? Promise.resolve(Response.json({ popular: ['زنجیر'], suggested: ['دستبند'] }))
      : suggestions(url, init),
  );
}

function openSearch() {
  render(<StorefrontSearch />);
  fireEvent.click(screen.getByRole('button', { name: 'جستجو در محصولات' }));
  return screen.getByRole('combobox', { name: 'نام محصول' });
}

describe('StorefrontSearch', () => {
  it('labels popularity separately from suggestions and hides both while typing', async () => {
    mockSearchFetch(vi.fn());
    const input = openSearch();

    expect(await screen.findByRole('heading', { name: 'جست‌وجوهای پرطرفدار' })).toBeVisible();
    expect(screen.getByRole('heading', { name: 'جست‌وجوهای پیشنهادی' })).toBeVisible();
    const href = screen.getByRole('link', { name: 'زنجیر' }).getAttribute('href');
    expect(new URL(href!, 'https://store.example').searchParams.get('q')).toBe('زنجیر');
    fireEvent.change(input, { target: { value: 'ن' } });
    expect(screen.queryByRole('link', { name: 'زنجیر' })).not.toBeInTheDocument();
  });

  it('debounces normalized suggestions and supports keyboard selection', async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: vi.fn().mockResolvedValue({
        categories: [],
        brands: [],
        items: [
          {
            id: 'product-1',
            name: 'انگشتر یاقوت',
            slug: 'ruby-ring',
            salePriceToman: 850_000,
            compareAtPriceToman: null,
            primaryMedia: null,
          },
        ],
      }),
    });
    mockSearchFetch(fetchMock);
    const input = openSearch();

    fireEvent.change(input, { target: { value: 'انگشتر نقره' } });
    fireEvent.change(input, { target: { value: 'انگشتر ياقوت' } });
    await act(async () => {
      vi.advanceTimersByTime(299);
    });
    expect(fetchMock).not.toHaveBeenCalled();
    await act(async () => {
      vi.advanceTimersByTime(1);
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/catalog/search/suggestions?q=%D8%A7%D9%86%DA%AF%D8%B4%D8%AA%D8%B1%20%DB%8C%D8%A7%D9%82%D9%88%D8%AA',
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
    const option = screen.getByRole('option', { name: /انگشتر یاقوت/ });
    expect(option).toHaveAttribute('href', '/products/ruby-ring');

    fireEvent.keyDown(input, { key: 'ArrowDown' });
    expect(option).toHaveAttribute('aria-selected', 'true');
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(clickSpy).toHaveBeenCalledTimes(1);
  });

  it('shows matching categories and brands before product suggestions', async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: vi.fn().mockResolvedValue({
        categories: [{ id: 'category-1', name: 'انگشتر', slug: 'rings' }],
        brands: [{ id: 'brand-1', name: 'حمیدیان', slug: 'hamidian' }],
        items: [
          {
            id: 'product-1',
            name: 'انگشتر حمیدیان',
            slug: 'hamidian-ring',
            salePriceToman: 850_000,
            compareAtPriceToman: null,
            primaryMedia: null,
          },
        ],
      }),
    });
    mockSearchFetch(fetchMock);
    const input = openSearch();

    fireEvent.change(input, { target: { value: 'انگشتر حمیدیان' } });
    await act(async () => {
      vi.advanceTimersByTime(300);
    });

    expect(screen.getByText('دسته‌بندی‌ها')).toBeInTheDocument();
    expect(screen.getByText('برندها')).toBeInTheDocument();
    expect(screen.getByText('محصولات')).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'انگشتر' })).toHaveAttribute(
      'href',
      '/categories/rings',
    );
    expect(screen.getByRole('option', { name: 'حمیدیان' })).toHaveAttribute(
      'href',
      '/brands/hamidian',
    );

    fireEvent.keyDown(input, { key: 'ArrowDown' });
    expect(screen.getByRole('option', { name: 'انگشتر' })).toHaveAttribute('aria-selected', 'true');
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    expect(screen.getByRole('option', { name: 'حمیدیان' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
  });

  it('aborts an in-flight suggestion request when the query changes', async () => {
    vi.useFakeTimers();
    let firstSignal: AbortSignal | undefined;
    const fetchMock = vi.fn((_url: string, init?: RequestInit) => {
      firstSignal ??= init?.signal as AbortSignal | undefined;
      return new Promise<Response>(() => {});
    });
    mockSearchFetch(fetchMock);
    const input = openSearch();

    fireEvent.change(input, { target: { value: 'انگشتر' } });
    await act(async () => {
      vi.advanceTimersByTime(300);
    });
    expect(firstSignal?.aborted).toBe(false);

    fireEvent.change(input, { target: { value: 'گردنبند' } });
    expect(firstSignal?.aborted).toBe(true);
  });

  it('shows empty and API error states', async () => {
    vi.useFakeTimers();
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: vi.fn().mockResolvedValue({ items: [], categories: [], brands: [] }),
      })
      .mockResolvedValueOnce({ ok: false, json: vi.fn().mockResolvedValue({}) });
    mockSearchFetch(fetchMock);
    const input = openSearch();

    fireEvent.change(input, { target: { value: 'ناموجود' } });
    await act(async () => {
      vi.advanceTimersByTime(300);
    });
    expect(screen.getByText('نتیجه‌ای برای این عبارت پیدا نشد.')).toBeInTheDocument();

    fireEvent.change(input, { target: { value: 'خطای جستجو' } });
    await act(async () => {
      vi.advanceTimersByTime(300);
    });
    expect(screen.getByRole('alert')).toHaveTextContent('دریافت پیشنهادها انجام نشد');
  });
});
