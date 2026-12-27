import { expect, test } from '@playwright/test';

import { expectNoHorizontalOverflow, waitForClientHydration } from './support/accessibility';

const mockApi = 'http://127.0.0.1:4311';
const baseSlug = 'silver-ring';
const chainSlug = 'athena-gold-silver-chain-45cm-model-2';
const chainName = 'زنجیر نقره آتنا';

test('offers a complement on the product, after add and in cart with an explicit variant', async ({
  page,
  request,
}) => {
  const detail = await request.get(`${mockApi}/api/v1/catalog/public/products/${chainSlug}`);
  expect(detail.ok()).toBe(true);
  const chain = await detail.json();
  const [variant] = chain.variants;
  const chosenId = '27000000-0000-4000-8000-000000000002';
  const options = {
    ...chain,
    sizeMode: 'NONE',
    variants: [
      { ...variant, id: '27000000-0000-4000-8000-000000000001', name: 'مدل الف' },
      { ...variant, id: chosenId, name: 'مدل ب' },
    ],
  };
  await page.route('**/api/catalog/complements', (route) => {
    const body = route.request().postDataJSON() as { sources: string[]; excluded: string[] };
    const offers =
      body.sources.includes(baseSlug) && !body.excluded.includes(chainSlug)
        ? [{ product: chain, sourceSlug: baseSlug }]
        : [];
    return route.fulfill({ json: offers });
  });
  await page.route(`**/api/catalog/products/${chainSlug}/complement-options`, (route) =>
    route.fulfill({ json: options }),
  );
  await page.route('**/api/cart/review', async (route) => {
    const response = await route.fetch();
    const { lines } = await response.json();
    const { items } = route.request().postDataJSON();
    await route.fulfill({
      response,
      json: {
        lines: items.map(
          ({ variantId, quantity }: { variantId: string; quantity: number }, index: number) =>
            variantId === chosenId
              ? {
                  variantId,
                  productSlug: chainSlug,
                  productName: chainName,
                  variantLabel: 'مدل: مدل ب',
                  unitSalePriceToman: chain.salePriceToman,
                  unitCompareAtPriceToman: chain.compareAtPriceToman,
                  unitPlatingPriceToman: 0,
                  platingLeadTimeDays: 0,
                  platingType: null,
                  quantity,
                  maxQuantity: variant.availableQuantity,
                }
              : lines[index],
        ),
      },
    });
  });

  await page.goto('/products/silver-ring');
  await waitForClientHydration(page);
  await expect(page.getByRole('heading', { name: 'مکمل‌های این محصول' })).toBeVisible();
  await page.getByRole('button', { name: 'افزودن به سبد خرید' }).click();
  const added = page.getByRole('dialog', { name: 'انگشتر نقره حمیدیان به سبد اضافه شد' });
  await expect(added.getByRole('heading', { name: 'مکمل‌های پیشنهادی' })).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await added.getByRole('link', { name: 'مشاهدهٔ سبد خرید' }).click();
  await expect(page).toHaveURL(/\/cart$/);
  const complements = page.getByRole('region', { name: 'مکمل‌های سبد خرید' });
  await complements
    .getByRole('button', { name: `انتخاب تنوع ${chainName}` })
    .click({ timeout: 15_000 });

  const choice = page.getByRole('dialog', { name: chainName });
  const add = choice.getByRole('button', { name: 'افزودن به سبد خرید' });
  await expect(add).toBeDisabled();
  await choice.getByText('مدل ب', { exact: true }).click();
  await expect(add).toBeEnabled();
  await expectNoHorizontalOverflow(page);
  const afterAdd = page.waitForRequest(
    (outgoing) =>
      new URL(outgoing.url()).pathname === '/api/catalog/complements' &&
      outgoing.postDataJSON().excluded.includes(chainSlug),
  );
  const reviewed = page.waitForResponse((response) => {
    const incoming = response.request();
    return (
      new URL(incoming.url()).pathname === '/api/cart/review' &&
      incoming.method() === 'POST' &&
      incoming
        .postDataJSON()
        .items.some(({ variantId }: { variantId: string }) => variantId === chosenId)
    );
  });
  await add.click();
  await afterAdd;
  expect((await reviewed).ok()).toBe(true);
  await expect(choice).toBeHidden();
  await expect(complements).toBeHidden();
  await expect(page.getByRole('link', { name: chainName, exact: true })).toBeVisible();
  await expect(page.getByText('مدل ب', { exact: false })).toBeVisible();
  await expect(page).toHaveURL(/\/cart$/);
  await page.unrouteAll({ behavior: 'wait' });
});

test('keeps the normal cart action available if the complement request fails', async ({ page }) => {
  await page.route('**/api/catalog/complements', (route) =>
    route.fulfill({ status: 502, json: [] }),
  );
  await page.goto('/products/silver-ring');
  await waitForClientHydration(page);
  await page.getByRole('button', { name: 'افزودن به سبد خرید' }).click();
  await page.getByRole('link', { name: 'مشاهده سبد خرید', exact: true }).click();
  await expect(page).toHaveURL(/\/cart$/);
  await expect(page.getByRole('link', { name: 'انگشتر نقره حمیدیان', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'مکمل‌های سبد خرید' })).toBeHidden();
});
