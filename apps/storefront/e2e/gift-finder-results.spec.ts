import { expect, test, type Page } from '@playwright/test';
import type { GiftFinderRequest, GiftFinderResults } from '../src/lib/catalog/gift-finder';
import {
  expectNoHorizontalOverflow,
  expectNoWcagViolations,
  waitForClientHydration,
} from './support/accessibility';

const resultsEndpoint = '**/api/catalog/gift-finder';

async function submitPreferences(page: Page) {
  await page.goto('/gift-finder');
  await waitForClientHydration(page);
  await page.getByRole('button', { name: 'مادر', exact: true }).click();
  await page.getByRole('button', { name: 'ادامه', exact: true }).click();
  await page.getByRole('button', { name: 'ادامه', exact: true }).click();
  await page.getByRole('button', { name: 'دیدن پیشنهادها' }).click();
}

test('groups genuine recommendations, sorts and appends once, and restores the results after a product visit', async ({
  page,
}, testInfo) => {
  const calls: GiftFinderRequest[] = [];
  let appendAttempts = 0;
  let sortAttempts = 0;
  await page.route(resultsEndpoint, async (route) => {
    const query = route.request().postDataJSON() as GiftFinderRequest;
    calls.push(query);
    if (query.page === 1 && query.sort === 'price-asc' && ++sortAttempts === 1) {
      return route.fulfill({ status: 503 });
    }
    if (query.page === 2 && ++appendAttempts === 1) return route.fulfill({ status: 503 });
    const upstream = await route.fetch({ postData: {} });
    const [ring] = ((await upstream.json()) as GiftFinderResults).items;
    const best = {
      ...ring,
      match: 'matched',
      reasons: [{ group: 'recipient', match: 'direct', label: 'مادر' }],
    };
    const economical = Array.from({ length: 4 }, (_, index) => ({
      ...ring,
      id: `value-${index}`,
      name: `گزینهٔ اقتصادی ${index + 1}`,
      section: 'economical',
      matchedPriceToman: 500_000 + index * 10_000,
      salePriceToman: 500_000 + index * 10_000,
    }));
    const other = Array.from({ length: 4 }, (_, index) => ({
      ...ring,
      id: `other-${index + 1}`,
      name: `پیشنهاد ${index + 1}`,
      section: 'other',
    }));
    if (query.sort === 'price-asc') other.reverse();
    const items =
      query.page === 2
        ? [other[3], { ...ring, id: 'next', name: 'پیشنهاد صفحهٔ دوم', section: 'other' }]
        : [
            best,
            ...Array.from({ length: 3 }, (_, index) => ({
              ...ring,
              id: `best-${index}`,
              name: `انتخاب برتر ${index + 2}`,
            })),
            ...economical,
            ...other,
          ];
    await route.fulfill({
      json: {
        items,
        page: query.page,
        pageSize: 12,
        total: 13,
        totalPages: 2,
        suggestedBudget: null,
      },
    });
  });

  await submitPreferences(page);
  const best = page.getByRole('region', { name: 'بهترین انتخاب‌ها برای شما' });
  const economical = page.getByRole('region', { name: 'انتخاب‌های اقتصادی‌تر' });
  const other = page.getByRole('region', { name: 'سایر پیشنهادهای مناسب شما' });
  await expect(best.getByText('مناسب برای مادر')).toBeVisible();
  await expect(
    best
      .getByRole('listitem')
      .first()
      .getByText(/۸۰۰.۰۰۰ تومان/),
  ).toBeVisible();
  await expect(economical.getByRole('listitem')).toHaveCount(4);
  await expect(other.getByRole('listitem')).toHaveCount(4);
  if (testInfo.project.use.isMobile) {
    const title = await page.getByRole('heading', { level: 1 }).boundingBox();
    const complete = await page.getByText('انتخاب هدیه در ۳ مرحله تکمیل شد').boundingBox();
    expect(title!.height).toBeLessThanOrEqual(56);
    expect(complete!.y).toBeGreaterThan(title!.y + title!.height);
  }
  const imageDimensions = await page.locator('.sf-catalog-card__media').evaluateAll((elements) =>
    elements.map((element) => {
      const { width, height } = element.getBoundingClientRect();
      return Math.abs(width - height);
    }),
  );
  expect(imageDimensions).toHaveLength(12);
  expect(Math.max(...imageDimensions)).toBeLessThan(1);
  const columns = testInfo.project.name === 'Desktop Chrome' ? 4 : 2;
  await expect
    .poll(() =>
      other
        .locator('ul')
        .evaluate((list) => getComputedStyle(list).gridTemplateColumns.split(' ').length),
    )
    .toBe(columns);
  await expectNoHorizontalOverflow(page);
  await expectNoWcagViolations(page, testInfo);
  await page.screenshot({ path: testInfo.outputPath('gift-finder-results.png'), fullPage: true });

  const sort = page.getByRole('combobox', { name: 'مرتب‌سازی سایر پیشنهادها' });
  await sort.click();
  await page.getByRole('option', { name: 'کمترین قیمت' }).click();
  await expect(other.getByRole('alert')).toHaveText('دریافت پیشنهادها انجام نشد.');
  await expect(other.getByRole('heading').nth(1)).toHaveText('پیشنهاد 1');
  await other.getByRole('button', { name: 'تلاش دوباره' }).click();
  await expect(other.getByRole('heading').nth(1)).toHaveText('پیشنهاد 4');
  const loadMore = page.getByRole('button', { name: 'مشاهدهٔ همهٔ پیشنهادها' });
  await loadMore.click();
  await expect(
    page.getByRole('alert').filter({ hasText: 'دریافت پیشنهادهای بیشتر انجام نشد' }),
  ).toBeVisible();
  await expect(other.getByRole('listitem')).toHaveCount(4);
  await page.getByRole('button', { name: 'تلاش دوباره' }).click();
  await expect(other.getByRole('listitem')).toHaveCount(5);
  await expect(loadMore).toHaveCount(0);
  expect(calls.map(({ page, sort }) => [page, sort])).toEqual([
    [1, 'relevance'],
    [1, 'price-asc'],
    [1, 'price-asc'],
    [2, 'price-asc'],
    [2, 'price-asc'],
  ]);

  const product = other.getByRole('link', { name: 'پیشنهاد صفحهٔ دوم' }).last();
  await product.scrollIntoViewIfNeeded();
  const scrollY = await page.evaluate(() => window.scrollY);
  expect(scrollY).toBeGreaterThan(500);
  await product.click();
  await expect(page).toHaveURL(/\/products\/silver-ring\?giftVariant=/);
  await page.goBack();
  await expect(other.getByRole('listitem')).toHaveCount(5);
  await expect(sort).toHaveText('کمترین قیمت');
  await expect
    .poll(async () => Math.abs((await page.evaluate(() => window.scrollY)) - scrollY))
    .toBeLessThan(12);
  await page.setViewportSize({ width: columns === 4 ? 390 : 1440, height: 900 });
  await expectNoHorizontalOverflow(page);
  await expect(other.getByRole('listitem')).toHaveCount(5);
  await expect(sort).toHaveText('کمترین قیمت');
  expect(calls).toHaveLength(5);

  await page.getByRole('button', { name: 'ویرایش گیرندهٔ هدیه، مادر' }).click();
  await expect(page.getByRole('button', { name: 'مادر', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(best).toHaveCount(0);
});

test('retries a failed search and ignores a response after preferences are edited', async ({
  page,
}) => {
  let calls = 0;
  let completePending!: () => void;
  const pending = new Promise<void>((resolve) => {
    completePending = resolve;
  });
  await page.route(resultsEndpoint, async (route) => {
    calls++;
    if (calls === 1) return route.fulfill({ status: 503 });
    await pending;
    await route.continue().catch(() => undefined);
  });
  await submitPreferences(page);
  await expect(
    page.getByRole('alert').filter({ hasText: 'دریافت پیشنهادها انجام نشد.' }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'تلاش دوباره' }).click();
  await expect(page.getByRole('status')).toContainText('در حال بررسی قیمت و موجودی');
  await expect.poll(() => calls).toBe(2);
  await page.getByRole('button', { name: 'ویرایش گیرندهٔ هدیه، مادر' }).click();
  completePending();
  await expect(page.getByRole('heading', { name: 'برای چه کسی هدیه می‌خرید؟' })).toBeFocused();
  await expect(page.getByRole('heading', { name: 'پیشنهادهای هدیه برای شما' })).toHaveCount(0);
});
