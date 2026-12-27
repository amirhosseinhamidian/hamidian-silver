import { defineConfig, devices } from '@playwright/test';

const storefrontOrigin = 'http://localhost:4310';
const mockApiOrigin = 'http://127.0.0.1:4311';
const adminOrigin = 'http://localhost:4312';
const browserChannel = process.env.PLAYWRIGHT_BROWSER_CHANNEL?.trim() || 'chrome';
const uiSmoke = process.env.PLAYWRIGHT_UI_SMOKE === '1';

export default defineConfig({
  testDir: './e2e',
  ...(uiSmoke ? { testMatch: '**/development-smoke.ts' } : {}),
  timeout: 90_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 2 : 0,
  workers: 1,
  reporter: process.env.CI ? [['line'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: storefrontOrigin,
    locale: 'fa-IR',
    timezoneId: 'Asia/Tehran',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
  },
  webServer: [
    {
      command: 'node e2e/support/mock-commerce-api.mjs',
      url: `${mockApiOrigin}/health`,
      reuseExistingServer: !uiSmoke && !process.env.CI,
      timeout: 30_000,
    },
    {
      command: 'pnpm dev --hostname localhost --port 4310',
      url: `${storefrontOrigin}/products/silver-ring`,
      reuseExistingServer: !uiSmoke && !process.env.CI,
      timeout: 120_000,
      env: {
        HAMIDIAN_API_ORIGIN: mockApiOrigin,
        MEDIA_PUBLIC_BASE_URL: `${mockApiOrigin}/media`,
        STOREFRONT_PUBLIC_ORIGIN: storefrontOrigin,
        ADMIN_APP_ORIGIN: uiSmoke ? adminOrigin : mockApiOrigin,
        STOREFRONT_E2E: 'true',
        STOREFRONT_E2E_ALLOW_LOCAL_MEDIA: 'true',
        NEXT_PUBLIC_GA_MEASUREMENT_ID: '',
      },
    },
    ...(uiSmoke
      ? [
          {
            command: 'pnpm exec next dev --hostname localhost --port 4312',
            cwd: '../admin',
            url: `${adminOrigin}/login`,
            reuseExistingServer: false,
            timeout: 120_000,
            env: {
              ADMIN_E2E: 'true',
              HAMIDIAN_SOF_ADMIN_NAVIGATION: 'true',
              HAMIDIAN_API_ORIGIN: mockApiOrigin,
              NEXT_PUBLIC_STOREFRONT_URL: storefrontOrigin,
            },
          },
        ]
      : []),
  ],
  projects: [
    {
      name: 'Desktop Chrome',
      use: {
        ...devices['Desktop Chrome'],
        channel: browserChannel,
        viewport: { width: 1440, height: 900 },
      },
    },
    {
      name: 'Tablet Chrome',
      use: {
        ...devices['Desktop Chrome'],
        channel: browserChannel,
        viewport: { width: 768, height: 1024 },
        hasTouch: true,
      },
    },
    {
      name: 'Mobile Chrome',
      use: { ...devices['Pixel 7'], channel: browserChannel },
    },
  ],
});
