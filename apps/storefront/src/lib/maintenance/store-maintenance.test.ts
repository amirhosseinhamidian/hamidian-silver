import { unstable_doesMiddlewareMatch } from 'next/experimental/testing/server';
import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { config, proxy } from '@/proxy';

const normal = {
  mode: 'NORMAL',
  websiteOrdersPaused: false,
  newPaymentsPaused: false,
  message: null,
  until: null,
  contactPhone: null,
};

function visit(path: string, method = 'GET') {
  return proxy(new NextRequest('https://shop.example' + path, { method }));
}

describe('store maintenance routing', () => {
  beforeEach(() => {
    vi.stubEnv('HAMIDIAN_API_ORIGIN', 'https://api.example');
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('leaves normal catalog and checkout pages available and tolerates the previous API version', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(Response.json(normal))
        .mockResolvedValueOnce(new Response(null, { status: 404 })),
    );
    const catalog = await visit('/products');
    expect(catalog.headers.get('x-middleware-next')).toBe('1');
    expect(catalog.headers.get('X-Robots-Tag')).toBeNull();
    expect((await visit('/checkout')).headers.get('x-middleware-next')).toBe('1');
  });

  it('keeps catalog open in drain and stops checkout', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Response.json({
          ...normal,
          mode: 'DRAIN',
          websiteOrdersPaused: true,
          newPaymentsPaused: true,
        }),
      ),
    );
    expect((await visit('/products')).headers.get('x-middleware-next')).toBe('1');
    const checkout = await visit('/checkout');
    expect(checkout.status).toBe(503);
    expect(await checkout.text()).toContain('<h1>ثبت سفارش موقتاً متوقف است</h1>');
  });

  it('renders a maintenance 503 with safe message markup and a retry delay', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Response.json({
          ...normal,
          mode: 'MAINTENANCE',
          message: '<script>bad()</script>',
          contactPhone: '+982112345678',
          until: new Date(Date.now() + 120_000).toISOString(),
        }),
      ),
    );
    const response = await visit('/products');
    expect(response.status).toBe(503);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(response.headers.get('X-Robots-Tag')).toBe('noindex, nofollow');
    expect(Number(response.headers.get('Retry-After'))).toBeGreaterThan(0);
    const html = await response.text();
    expect(html).toContain('&lt;script&gt;bad()&lt;/script&gt;');
    expect(html).toContain('href="tel:+982112345678"');
    expect(html).toContain('زمان تقریبی بازگشت');
    expect(html).toContain('href="/maintenance/maintenance.css"');
    expect(html).toContain('src="/brand/hamidian-signature.png"');
    expect(html).toContain('src="/icons/social/bale.svg"');
    expect(html).toContain('href="https://www.instagram.com/silverhamidian/"');
    expect(html).toContain('href="https://t.me/silverhamidian"');
    expect(html).toContain('href="https://ble.ir/hamidiansilver"');
    expect(html).not.toContain('<script>');
    const head = await visit('/products', 'HEAD');
    expect(head.status).toBe(503);
    expect(head.headers.get('X-Robots-Tag')).toBe('noindex, nofollow');
    expect(head.headers.has('Retry-After')).toBe(true);
    expect(await head.text()).toBe('');
  });

  it('skips invalid contact and expired, missing or invalid reopening times', async () => {
    for (const until of [new Date(0).toISOString(), null, 'invalid']) {
      vi.stubGlobal(
        'fetch',
        vi.fn(() =>
          Response.json({
            ...normal,
            mode: 'MAINTENANCE',
            contactPhone: 'javascript:alert(1)',
            until,
          }),
        ),
      );
      const response = await visit('/products');
      expect(response.status).toBe(503);
      expect(response.headers.has('Retry-After')).toBe(false);
      const html = await response.text();
      expect(html).not.toContain('زمان تقریبی بازگشت');
      expect(html).not.toContain('href="tel:');
    }
  });

  it.each([
    '/maintenance/maintenance.css',
    '/maintenance/Peyda-Regular.ttf',
    '/maintenance/Peyda-Bold.ttf',
    '/brand/hamidian-signature.png',
    '/icons/social/bale.svg',
  ])('does not route maintenance asset %s through the maintenance check', (url) => {
    expect(unstable_doesMiddlewareMatch({ config, url })).toBe(false);
  });

  it('leaves payment results and return callbacks outside the public shutdown', async () => {
    const network = vi.fn().mockRejectedValue(new Error('offline'));
    vi.stubGlobal('fetch', network);
    expect(
      unstable_doesMiddlewareMatch({ config, url: '/api/payment/callback/synthetic/mellat' }),
    ).toBe(false);
    expect(unstable_doesMiddlewareMatch({ config, url: '/products/silver-ring' })).toBe(true);
    expect((await visit('/payment/result')).headers.get('x-middleware-next')).toBe('1');
    expect(network).not.toHaveBeenCalled();
    expect((await visit('/')).status).toBe(503);
  });
});
