import { describe, expect, it } from 'vitest';
import { isDevelopmentPublicImage } from './development-public-image';

const base = 'http://localhost:3000/media';

describe('public loopback media in development', () => {
  it('lets the browser fetch images only from the configured public media origin', () => {
    expect(isDevelopmentPublicImage(`${base}/catalog/%D8%A2%D8%B0%D8%B1.png`, base, true)).toBe(
      true,
    );
    expect(isDevelopmentPublicImage(`${base}/catalog/a.png`, base, false)).toBe(false);
    expect(
      isDevelopmentPublicImage(
        'http://127.0.0.1:3100/media/a.png',
        'http://127.0.0.1:3100/media',
        true,
      ),
    ).toBe(true);
  });

  it.each([
    '/media/catalog/a.png',
    'http://127.0.0.1:3000/media/catalog/a.png',
    'http://localhost:3001/media/catalog/a.png',
    'http://192.168.1.1:3000/media/catalog/a.png',
    'http://user@localhost:3000/media/catalog/a.png',
    'http://localhost:3000/api/v1/orders',
    `${base}/catalog/a.png?path=unknown`,
    `${base}/catalog/%2Fprivate.png`,
    `${base}/catalog/.hidden`,
    `${base}/catalog/%252e%252e/secret.png`,
    `${base}/catalog/%2E%2E/../../secret.png`,
  ])('does not open a direct browser path for %s', (source) => {
    expect(isDevelopmentPublicImage(source, base, true)).toBe(false);
  });
});
