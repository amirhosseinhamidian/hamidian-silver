import type { components } from '@hamidian/contracts';
import { expect, test } from '@playwright/test';

const adminOrigin = 'http://127.0.0.1:4311';
const storeOrigin = 'http://localhost:4310';
const nonce = '11111111-2222-4333-8444-555555555555';
const hostPath = `${adminOrigin}/__e2e/festival-preview-host`;

type PublicDesign = components['schemas']['PublicFestivalDesignDto'];

const snapshot = {
  title: 'طرح خصوصی جشنواره',
  story: 'توضیح ذخیره‌نشده',
  slug: 'festival-nowruz',
  campaignId: nonce,
  endsAt: '2099-03-22T00:00:00Z',
  design: {
    theme: {
      background: '#21162d',
      surface: '#282237',
      foreground: '#ffffff',
      accent: '#ffd0ef',
      decoration: 'NONE',
      motion: 'STILL',
    },
    filterCategories: [],
    filterBrands: [],
    sections: [{ kind: 'PRODUCTS', title: 'محصولات خصوصی', layout: 'GRID' }],
  } satisfies PublicDesign,
  products: {
    page: 1,
    total: 1,
    pageSize: 8,
    totalPages: 1,
    items: [
      {
        id: nonce,
        slug: 'silver-ring',
        name: 'انگشتر پیش‌نمایش',
        availableQuantity: 1,
        isAvailable: true,
        salePriceToman: 800_000,
        compareAtPriceToman: null,
        primaryMedia: null,
        brand: null,
        categories: [],
      },
    ],
  },
  announcement: {
    name: 'جشنوارهٔ خصوصی',
    message: 'متن اعلان ذخیره‌نشده',
    endsAt: '2099-03-22T00:00:00Z',
    ctaPath: '/products',
    ctaLabel: 'دیدن پیشنهاد',
    media: null,
    display: { showCountdown: false },
  },
};

test('keeps the preview private and accepts successive snapshots only for the paired window', async ({
  page,
  request,
}) => {
  const shell = await request.get(`${storeOrigin}/campaign-preview`);
  expect(shell.ok()).toBe(true);
  // next dev overrides the HTML cache header for the shell. Draft data is delivered separately.
  expect(shell.headers()['cache-control']).toMatch(/\bno-store\b|^no-cache, must-revalidate$/);
  expect(shell.headers()['x-robots-tag']).toContain('noindex');
  expect(await shell.text()).not.toContain(snapshot.title);

  expect(shell.headers()['referrer-policy']).toBe('no-referrer');
  expect(shell.headers()['content-security-policy']).toContain("frame-ancestors 'self'");
  const previewWrites: string[] = [];
  page.context().on('request', (entry) => {
    const url = new URL(entry.url());
    if (entry.method() !== 'GET' || /google-analytics|googletagmanager/.test(url.hostname))
      previewWrites.push(url.pathname);
  });

  const previewUrl = `${storeOrigin}/campaign-preview#${new URLSearchParams({ nonce, admin: adminOrigin })}`;
  await page.route(hostPath, (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: `<button id="open">Open preview</button><script>
      const openerButton = document.querySelector('#open');
      openerButton.addEventListener('click', () => { window.previewPopup = window.open(${JSON.stringify(previewUrl)}); });
      window.addEventListener('message', (event) => {
        if (event.origin === ${JSON.stringify(storeOrigin)} && event.source === window.previewPopup && event.data?.kind === 'festival-preview-ready') {
          document.body.dataset.ready = 'yes';
        }
      });
    </script>`,
    }),
  );
  await page.goto(hostPath);
  const popupPromise = page.waitForEvent('popup');
  await page.getByRole('button', { name: 'Open preview' }).click();
  const popup = await popupPromise;
  await expect(page.locator('body')).toHaveAttribute('data-ready', 'yes');

  async function send(
    value: Omit<typeof snapshot, 'announcement' | 'design'> & {
      design: PublicDesign;
      previewTime?: string;
      announcement?: typeof snapshot.announcement;
      homepageSlide?: components['schemas']['CampaignBannerDto'];
      catalogBanner?: components['schemas']['CampaignBannerDto'];
      timing?: 'BEFORE' | 'ACTIVE' | 'AFTER';
    },
    token: string,
  ) {
    await page.evaluate(
      ({ value, token, origin }) => {
        const { previewPopup } = window as typeof window & { previewPopup?: Window | null };
        if (!previewPopup || previewPopup.closed) {
          throw new Error('The festival preview window is unavailable.');
        }
        previewPopup.postMessage(
          { kind: 'festival-preview', nonce: token, payload: value },
          origin,
        );
      },
      { value, token, origin: storeOrigin },
    );
  }

  const frame = popup.frameLocator('iframe');
  await send(snapshot, 'incorrect');
  await expect(frame.getByText('پیش‌نمایش را از پنل کمپین باز کنید.')).toBeVisible();
  await popup.evaluate(
    ({ token, payload }) => {
      window.postMessage(
        { kind: 'festival-preview', nonce: token, payload },
        window.location.origin,
      );
    },
    { token: nonce, payload: snapshot },
  );
  await expect(frame.getByRole('heading', { name: snapshot.title })).toHaveCount(0);
  await send({ ...snapshot, products: { ...snapshot.products, total: 0, items: [] } }, nonce);
  await expect(frame.getByRole('heading', { name: snapshot.title })).toBeVisible();
  await expect(frame.getByText('محصولی مطابق تنظیمات فعلی مجموعه وجود ندارد.')).toBeVisible();
  await expect(frame.getByText('انگشتر پیش‌نمایش')).toHaveCount(0);
  await send(snapshot, nonce);
  await expect(frame.getByRole('heading', { name: snapshot.title })).toBeVisible();
  await expect(frame.getByText(snapshot.announcement.message)).toBeVisible();
  await expect(frame.getByRole('button', { name: 'افزودن به علاقه‌مندی‌ها' })).toBeDisabled();
  await frame.getByRole('link', { name: 'دیدن پیشنهاد', exact: true }).click();
  await expect(frame.getByRole('heading', { name: snapshot.title })).toBeVisible();

  await popup.getByRole('button', { name: 'موبایل', exact: true }).click();
  await expect(popup.locator('iframe')).toHaveCSS('width', '390px');
  await popup.getByRole('button', { name: 'تبلت', exact: true }).click();
  await expect(popup.locator('iframe')).toHaveCSS('width', '820px');
  await popup.getByRole('button', { name: 'تمام‌صفحه', exact: true }).click();
  await expect(popup.getByRole('button', { name: 'تمام‌صفحه', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await send({ ...snapshot, title: 'طرح خصوصی ویرایش‌شده' }, nonce);
  await expect(frame.getByRole('heading', { name: 'طرح خصوصی ویرایش‌شده' })).toBeVisible();
  await send({ ...snapshot, timing: 'BEFORE', announcement: undefined }, nonce);
  await expect(frame.getByText('پیش‌نمایش قبل از شروع جشنواره')).toBeVisible();
  await expect(frame.getByText(snapshot.announcement.message)).toHaveCount(0);
  const homepageSlide = {
    ...snapshot.announcement,
    message: 'متن اسلایدر خصوصی خانه',
    media: {
      id: nonce,
      url: `${adminOrigin}/media/silver-ring.png`,
      altText: 'تصویر اسلاید خانه',
      mimeType: 'image/png',
    },
    display: { title: 'اسلاید ذخیره‌نشدهٔ خانه', homePosition: 2 },
  };
  await send(
    {
      ...snapshot,
      timing: 'ACTIVE',
      homepageSlide,
      catalogBanner: {
        ...snapshot.announcement,
        message: 'متن پیش‌نمایش کاتالوگ',
        ctaLabel: null,
        ctaPath: null,
        display: { title: 'بنر خصوصی کاتالوگ', textBackgroundOpacity: 0 },
      },
    },
    nonce,
  );
  await expect(frame.getByText('پیش‌نمایش هنگام آغاز جشنواره')).toBeVisible();
  await expect(frame.getByText(snapshot.announcement.message)).toBeVisible();
  await frame.getByText('پیش‌نمایش جایگاه‌های دیگر', { exact: true }).click();
  await expect(frame.getByRole('heading', { name: 'اسلاید ذخیره‌نشدهٔ خانه' })).toBeVisible();
  await expect
    .poll(() =>
      frame
        .getByRole('img', { name: 'تصویر اسلاید خانه' })
        .evaluate((img: HTMLImageElement) => img.naturalWidth),
    )
    .toBeGreaterThan(0);
  await expect(frame.getByRole('complementary', { name: 'بنر خصوصی کاتالوگ' })).toBeVisible();
  await expect(frame.getByText('اسلایدر صفحهٔ نخست · جایگاه ۲')).toBeVisible();
  await send({ ...snapshot, timing: 'AFTER', announcement: undefined }, nonce);
  await expect(frame.getByText('پیش‌نمایش بعد از پایان جشنواره')).toBeVisible();
  await expect(frame.getByText(snapshot.announcement.message)).toHaveCount(0);
  const asset = {
    id: nonce,
    url: `${adminOrigin}/media/silver-ring.png`,
    mimeType: 'image/png',
    altText: 'طرح دسکتاپ',
  };
  await send(
    {
      ...snapshot,
      previewTime: '2099-03-21T23:00:00Z',
      endsAt: '2099-03-22T00:00:00Z',
      design: {
        ...snapshot.design,
        productFallbackPath: '/products',
        sections: [
          {
            id: 'countdown',
            kind: 'COUNTDOWN',
            title: 'مهلت پیشنهاد',
            layout: 'GRID',
            countdownEndsAt: '2099-03-21T23:15:00Z',
          },
          {
            id: 'intro',
            kind: 'INTRO',
            title: 'معرفی با تصویر',
            layout: 'GRID',
            artwork: {
              media: { ...asset, mimeType: 'image/gif' },
              mobileMedia: {
                ...asset,
                url: `${adminOrigin}/media/gift-intro-mobile.png`,
                altText: 'طرح موبایل',
              },
              stillMedia: { ...asset, altText: 'طرح ثابت دسکتاپ' },
              fit: 'CONTAIN',
            },
          },
          {
            id: 'offers',
            kind: 'OFFERS',
            title: 'پیشنهادها',
            layout: 'GRID',
            entries: [{ title: 'رفتن به معرفی', actionPath: '#festival-section-intro' }],
          },
          { id: 'picks', kind: 'PICKS', title: 'پرفروش‌ها', layout: 'GRID', empty: true },
        ],
      },
    },
    nonce,
  );
  await popup.getByRole('button', { name: 'دسکتاپ', exact: true }).click();
  await expect(frame.getByRole('img', { name: 'طرح دسکتاپ' })).toHaveClass(/object-contain/);
  await popup.emulateMedia({ reducedMotion: 'reduce' });
  await expect(frame.getByRole('img', { name: 'طرح ثابت دسکتاپ' })).toBeVisible();
  await popup.getByRole('button', { name: 'موبایل', exact: true }).click();
  await expect(frame.getByRole('img', { name: 'طرح موبایل' })).toBeVisible();
  await expect
    .poll(() =>
      frame
        .getByRole('img', { name: 'طرح موبایل' })
        .evaluate((img: HTMLImageElement) => img.naturalWidth),
    )
    .toBeGreaterThan(0);
  await expect(
    frame.locator('#festival-section-countdown [aria-label="شمارش معکوس"]'),
  ).toContainText(/۱[۴۵] دقیقه/);
  await expect(frame.getByRole('link', { name: 'رفتن به معرفی' })).toHaveAttribute(
    'href',
    '#festival-section-intro',
  );
  await frame.getByRole('link', { name: 'رفتن به معرفی' }).click();
  await expect(popup.locator('iframe')).toHaveAttribute(
    'src',
    `/campaign-preview?frame=1#nonce=${nonce}`,
  );
  await expect(frame.locator('#festival-section-intro')).toBeVisible();
  await expect(frame.getByText('این بخش هنوز محتوای واجد شرایط ندارد.')).toBeVisible();
  await expect(frame.locator('#campaign-products').getByRole('link')).toHaveAttribute(
    'href',
    '/products',
  );
  expect(previewWrites).toEqual([]);
  await popup.close();
});
