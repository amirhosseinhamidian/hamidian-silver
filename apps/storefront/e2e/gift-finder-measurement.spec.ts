import { expect, test } from '@playwright/test';
import { waitForClientHydration } from './support/accessibility';

test('sends consented gift funnel events and links a product visit without duplicates on reload', async ({
  page,
  request,
}) => {
  type Event = {
    stage: string;
    visitId: string;
    productSlugs: string[];
    gift?: Record<string, unknown>;
  };
  const control = 'http://127.0.0.1:4311/__e2e/measurements';
  const read = async (): Promise<Event[]> => (await request.get(control)).json();
  await request.post(control);
  await page.goto('/gift-finder');
  await waitForClientHydration(page);
  await page.getByRole('button', { name: 'مادر', exact: true }).click();
  await page.getByRole('button', { name: 'ادامه', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'بودجهٔ هدیه' })).toBeVisible();
  expect((await read()).filter((event) => event.gift)).toHaveLength(0);

  await page.evaluate(() =>
    localStorage.setItem('hamidian-analytics-consent-v1', String(Date.now())),
  );
  await page.goto('/gift-finder?gift_source=homepage&preset=mother');
  await expect(page.getByRole('heading', { name: 'بهترین انتخاب‌ها برای شما' })).toBeVisible();
  await expect
    .poll(async () => (await read()).filter(({ stage }) => stage === 'gift_results'))
    .toHaveLength(1);
  const result = (await read()).find(({ stage }) => stage === 'gift_results')!;
  expect(result.gift).toMatchObject({
    version: 1,
    entrySource: 'homepage',
    preset: 'mother',
    recipient: 'recipient:mother',
    budgetBand: 'under-3m',
    empty: false,
  });
  expect(result.productSlugs).toEqual([]);
  expect(JSON.stringify(result)).not.toMatch(/600000|900000|phone|email|customer/i);
  await page.reload();
  const product = page
    .getByRole('region', { name: 'بهترین انتخاب‌ها برای شما' })
    .getByRole('link', { name: 'انگشتر نقره حمیدیان' })
    .first();
  await expect(product).toBeVisible();
  await product.click();
  await expect(page).toHaveURL(/\/products\/silver-ring/);
  await expect
    .poll(async () => (await read()).some(({ stage }) => stage === 'view_item'))
    .toBe(true);
  const events = await read();
  expect(events.filter(({ stage }) => stage === 'gift_results')).toHaveLength(1);
  expect(events.find(({ stage }) => stage === 'select_item')).toMatchObject({
    visitId: result.visitId,
    productSlugs: ['silver-ring'],
    gift: { list: 'gift_finder', selectedProductId: expect.any(String) },
  });
  expect(events.find(({ stage }) => stage === 'view_item')?.visitId).toBe(result.visitId);
});
