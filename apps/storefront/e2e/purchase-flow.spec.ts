import { expect, test } from '@playwright/test';

import { expectNoHorizontalOverflow, waitForClientHydration } from './support/accessibility';

test.beforeEach(async ({ request }) => {
  const response = await request.post('http://127.0.0.1:4311/__e2e/reset');
  expect(response.ok()).toBeTruthy();
});

test('shows mixed festival pricing and asks for fresh consent when the checkout quote changes', async ({
  page,
  request,
}, testInfo) => {
  if (testInfo.project.name === 'Mobile Chrome') {
    await page.setViewportSize({ width: 320, height: 780 });
  }
  const active = await request.post('http://127.0.0.1:4311/__e2e/cart-campaign', {
    data: { enabled: true },
    maxRetries: 1,
  });
  expect(active.ok()).toBe(true);
  const line = (variantId: string, quantity: number, discountToman = 80_000) => ({
    lineId: `${variantId}/`,
    quantity,
    unitBaseToman: 900_000,
    unitRegularToman: 800_000,
    unitPlatingToman: 0,
    campaignDiscountToman: discountToman,
    lineTotalToman: quantity * 800_000 - discountToman,
    quotaLimitedQuantity: Math.max(0, quantity - 1),
  });
  const totals = (quantity: number, discountToman: number) => ({
    merchandiseTotalToman: quantity * 800_000,
    platingTotalToman: 0,
    discountTotalToman: discountToman,
    shippingTotalToman: 0,
    shippingDiscountToman: 0,
    walletAppliedToman: 0,
    payableToman: quantity * 800_000 - discountToman,
    campaignName: 'پیشنهاد جشنواره',
  });
  const cartCalculation = Promise.withResolvers<void>();
  await page.route('**/api/cart/promotion-estimate', async (route) => {
    const [{ variantId, quantity }] = route.request().postDataJSON().items;
    if (quantity === 2) await cartCalculation.promise;
    return route.fulfill({
      json: {
        ...totals(quantity, 80_000),
        pricingLines: [
          {
            ...line(variantId, quantity),
            conditionalOffers: [
              { name: 'پیشنهاد کوپنی', conditions: ['COUPON'], minimumToman: null },
            ],
          },
        ],
      },
    });
  });
  let quotes = 0;
  const checkoutCalculation = Promise.withResolvers<void>();
  await page.route('**/api/checkout/price-quote', async (route) => {
    const [{ variantId, quantity }] = route.request().postDataJSON().items;
    quotes += 1;
    const discount = quotes === 1 ? 80_000 : 50_000;
    if (quotes === 1) await checkoutCalculation.promise;
    return route.fulfill({
      json: {
        ...totals(quantity, discount),
        quoteToken: `festival-quote-${quotes}`,
        quoteVersion: 2,
        expiresAt: new Date(Date.now() + 300_000).toISOString(),
        couponStatus: 'UNAVAILABLE',
        pricingLines: [line(variantId, quantity, discount)],
        offerPlan: {
          quotaLimited: true,
          ordinaryItems: [
            {
              lineId: `${variantId}/`,
              variantId,
              quantity: 1,
              unitRegularToman: 800_000,
              quotaLimited: true,
            },
          ],
          offers: [
            {
              campaignId: 'festival',
              name: 'پیشنهاد جشنواره',
              merchandiseDiscountToman: discount,
              shippingDiscountToman: 0,
              items: [],
            },
          ],
        },
      },
    });
  });
  const submissions: unknown[] = [];
  await page.route('**/api/checkout/order', (route) => {
    submissions.push(route.request().postDataJSON());
    return route.fulfill({
      status: 409,
      json: {
        error: { code: 'ORDER_PRICE_QUOTE_CHANGED', message: 'The checkout quote changed.' },
      },
    });
  });
  try {
    await page.goto('/campaigns/festival-nowruz');
    const card = page
      .locator('#campaign-products')
      .getByRole('heading', { name: 'انگشتر نقره حمیدیان' });
    await card.locator('..').click();
    await expect(page).toHaveURL(/\/products\/silver-ring$/);
    await waitForClientHydration(page);
    await page.getByRole('button', { name: 'ورود یا ثبت‌نام' }).first().click();
    await page.getByLabel('شماره تلفن همراه').fill('09123456789');
    await page.getByRole('button', { name: 'ارسال کد تأیید' }).click();
    await page.getByLabel('رقم ۱ از ۵').fill('12345');
    await expect(page.getByText('با موفقیت وارد شدید')).toBeVisible();
    await expect(page.getByRole('dialog', { name: 'ورود موفق' })).toBeHidden();
    await page.getByRole('button', { name: 'افزودن به سبد خرید' }).click();
    await page.getByRole('link', { name: 'مشاهده سبد خرید' }).click();
    await page.getByRole('button', { name: 'افزایش تعداد' }).click();
    const pending = page
      .getByText('در حال محاسبهٔ سبد…', { exact: true })
      .filter({ visible: true });
    await expect(pending).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'ثبت سفارش', exact: true }).filter({ visible: true }),
    ).toBeDisabled();
    await expect(page.getByText('مجموع سبد خرید', { exact: true })).toHaveCount(0);
    cartCalculation.resolve();
    await expect(page.getByText('۱ واحد مازاد سهمیه با قیمت عادی محاسبه شده است.')).toBeVisible();
    await expect(page.getByText('نیاز به کد تخفیف')).toBeVisible();
    await expect(page.getByText('قیمت پایه هر واحد')).toBeVisible();
    await expect(page.getByText('جمع برآوردی این ردیف')).toBeVisible();
    await expect(
      page.getByText('مجموع سبد خرید', { exact: true }).filter({ visible: true }),
    ).toBeVisible();
    await expect(page.getByRole('link', { name: 'ثبت سفارش' })).toHaveCSS('white-space', 'nowrap');
    await expectNoHorizontalOverflow(page);
    await page.screenshot({ path: testInfo.outputPath('festival-cart-pricing.png') });

    await page.getByRole('link', { name: 'ثبت سفارش' }).click();
    await expect(page).toHaveURL(/\/checkout$/);
    await page.getByRole('button', { name: 'ادامه و پرداخت' }).click();
    await page.getByRole('radio', { name: /پرداخت کارت‌به‌کارت/ }).check();
    await page.getByRole('textbox', { name: 'کد تخفیف' }).fill('FESTIVAL');
    const review = page.getByRole('button', { name: 'بررسی مبلغ نهایی' });
    await review.click();
    await expect(pending).toBeVisible();
    await expect(review).toBeDisabled();
    await expect(page.getByText('مبلغ قابل پرداخت', { exact: true })).toHaveCount(0);
    checkoutCalculation.resolve();
    const details = page.getByRole('region', { name: 'جزئیات مبلغ کالاها' });
    await expect(details.getByText('۱,۵۲۰,۰۰۰ تومان')).toBeVisible();
    const consent = page.getByRole('checkbox', { name: /واحدهای مازاد سهمیه/ });
    await expect(consent).not.toBeChecked();
    expect(submissions).toEqual([]);
    await consent.check();
    const submit = page.getByRole('button', {
      name: 'ثبت سفارش و پرداخت کارت‌به‌کارت',
      exact: true,
    });
    await submit.click();
    await expect(page.getByText(/قیمت یا شرایط تخفیف تغییر کرده/)).toBeVisible();
    expect(submissions).toMatchObject([
      { quoteToken: 'festival-quote-1', confirmOrdinaryPrice: true },
    ]);
    await review.click();
    await expect(details.getByText('۱,۵۵۰,۰۰۰ تومان')).toBeVisible();
    await expect(consent).not.toBeChecked();
    await expectNoHorizontalOverflow(page);
    if (testInfo.project.name === 'Mobile Chrome') {
      const payable = page.getByText('مبلغ قابل پرداخت', { exact: true }).locator('..');
      const payableBox = await payable.boundingBox();
      const buttonBox = await submit.boundingBox();
      expect(payableBox).not.toBeNull();
      expect(buttonBox).not.toBeNull();
      expect(buttonBox!.x + buttonBox!.width).toBeLessThanOrEqual(payableBox!.x);
      expect(
        Math.abs(payableBox!.y + payableBox!.height / 2 - buttonBox!.y - buttonBox!.height / 2),
      ).toBeLessThan(3);
      expect(buttonBox!.y + buttonBox!.height).toBeLessThanOrEqual(
        (page.viewportSize()?.height ?? 720) + 1,
      );
    }
    await details.scrollIntoViewIfNeeded();
    await page.screenshot({ path: testInfo.outputPath('festival-checkout-pricing.png') });
  } finally {
    cartCalculation.resolve();
    checkoutCalculation.resolve();
    await request.post('http://127.0.0.1:4311/__e2e/cart-campaign', {
      data: { enabled: false },
      maxRetries: 1,
    });
  }
});

test('OTP → product → cart → checkout → card-to-card receipt', async ({ page, request }) => {
  let giftFinderVisitId: string;
  const funnelNames = () =>
    page.evaluate(() => {
      const session = JSON.parse(
        window.sessionStorage.getItem('hamidian-funnel-session-v1') ?? '{}',
      );
      const orders = JSON.parse(window.localStorage.getItem('hamidian-funnel-orders-v1') ?? '[]');
      return [...(session.events ?? []), ...orders].map((event) => event.name) as string[];
    });

  await test.step('opt in and select a product from the catalog', async () => {
    await page.goto('/privacy');
    await waitForClientHydration(page);
    const consent = page.getByRole('checkbox', { name: 'اجازهٔ ثبت آمار بازدید و خرید' });
    await expect(consent).not.toBeChecked();
    await consent.check();
    await page.goto(
      '/products?utm_source=newsletter&utm_medium=email&utm_campaign=winter-sale&utm_id=winter-1&utm_content=hero',
    );
    await waitForClientHydration(page);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', /\/products$/);
    await expect
      .poll(() => page.evaluate(() => localStorage.getItem('hamidian-attribution-v1')))
      .toContain('newsletter');
    await page
      .locator('a[href="/products/silver-ring"]')
      .filter({
        has: page.getByRole('heading', { name: 'انگشتر نقره حمیدیان', level: 2, exact: true }),
      })
      .click();
    await expect(page).toHaveURL(/\/products\/silver-ring$/);
    await expect
      .poll(funnelNames)
      .toEqual(expect.arrayContaining(['view_item_list', 'select_item', 'view_item']));
    await expect
      .poll(async () => {
        const response = await request.get('http://127.0.0.1:4311/__e2e/measurement-stages');
        expect(response.ok()).toBeTruthy();
        return response.json();
      })
      .toContain('view_item');
  });

  await test.step('keep the entry attribution across tagged internal navigation', async () => {
    const internal =
      '/products/silver-ring?utm_source=store-banner&utm_medium=referral&utm_campaign=internal';
    await page.evaluate((href) => history.pushState(null, '', href), internal);
    await expect(page).toHaveURL(/utm_source=store-banner/);

    await page.evaluate(
      (href) => {
        const link = document.createElement('a');
        link.href = href;
        document.body.append(link);
        link.click();
      },
      internal.replace('store-banner', 'store-footer'),
    );
    await expect(page).toHaveURL(/utm_source=store-footer/);
    await waitForClientHydration(page);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      'href',
      /\/products\/silver-ring$/,
    );
    const touches = await page.evaluate(() =>
      JSON.parse(localStorage.getItem('hamidian-attribution-v1') ?? '[]'),
    );
    expect(touches).toEqual([
      expect.objectContaining({ source: 'newsletter', campaignId: 'winter-1', content: 'hero' }),
    ]);
  });

  await test.step('follow a gift recommendation in the same visit', async () => {
    await page.goto('/gift-finder?gift_source=homepage&preset=mother');
    await page
      .getByRole('region', { name: 'بهترین انتخاب‌ها برای شما' })
      .getByRole('link', { name: 'انگشتر نقره حمیدیان' })
      .first()
      .click();
    await expect(page).toHaveURL(/\/products\/silver-ring/);
    giftFinderVisitId = await page.evaluate(() => {
      const session = JSON.parse(
        window.sessionStorage.getItem('hamidian-funnel-session-v1') ?? '{}',
      );
      return session.id;
    });
    expect(giftFinderVisitId).toMatch(/^[0-9a-f-]{36}$/);
  });

  await test.step('sign in with OTP', async () => {
    await expect(page.getByRole('heading', { name: 'انگشتر نقره حمیدیان' })).toBeVisible();
    await waitForClientHydration(page);
    await expectNoHorizontalOverflow(page);

    await page.getByRole('button', { name: 'ورود یا ثبت‌نام' }).first().click();
    const authDialog = page.getByRole('dialog', { name: 'ورود یا ثبت‌نام' });
    await authDialog.getByLabel('شماره تلفن همراه').fill('09123456789');
    await authDialog.getByRole('button', { name: 'ارسال کد تأیید' }).click();

    await expect(page.getByRole('dialog', { name: 'تأیید شماره همراه' })).toBeVisible();
    await page.getByLabel('رقم ۱ از ۵').fill('12345');
    await expect(page.getByText('با موفقیت وارد شدید')).toBeVisible();
    await expect(page.getByRole('link', { name: 'حساب کاربری' }).first()).toBeVisible();
    await expect(page.getByRole('dialog', { name: 'ورود موفق' })).toBeHidden({ timeout: 5_000 });
  });

  await test.step('add the product and review the cart', async () => {
    await page.getByRole('button', { name: 'افزودن به سبد خرید' }).click();
    await page.getByRole('link', { name: 'مشاهده سبد خرید' }).click();

    await expect(page).toHaveURL(/\/cart$/);
    await expect(page.getByRole('heading', { name: 'سبد خرید' })).toBeVisible();
    await expectNoHorizontalOverflow(page);
    await expect(page.getByText('انگشتر نقره حمیدیان').first()).toBeVisible();
    await page.getByRole('link', { name: 'ثبت سفارش' }).first().click();
  });

  await test.step('create the order and submit a card-to-card receipt', async () => {
    await expect(page).toHaveURL(/\/checkout$/);
    await expect(page.getByText('آدرس پیش‌فرض')).toBeVisible();
    await expect(page.getByText('پست پیشتاز')).toBeVisible();
    await expectNoHorizontalOverflow(page);
    await page.getByRole('button', { name: 'ادامه و پرداخت' }).click();
    const cardToCardMethod = page.getByRole('radio', { name: /پرداخت کارت‌به‌کارت/ });
    await expect(cardToCardMethod).toBeEnabled();
    await cardToCardMethod.check();
    const orderRequest = page.waitForRequest(
      (outgoing) =>
        new URL(outgoing.url()).pathname === '/api/checkout/order' && outgoing.method() === 'POST',
    );
    await page.getByRole('button', { name: 'ثبت سفارش و پرداخت کارت‌به‌کارت' }).click();
    expect((await orderRequest).postDataJSON()).toMatchObject({
      growthDevice: expect.stringMatching(/^(desktop|mobile|tablet)$/),
      attribution: {
        version: 1,
        giftFinderVisitId,
        touches: [
          {
            source: 'newsletter',
            medium: 'email',
            campaign: 'winter-sale',
            campaignId: 'winter-1',
            content: 'hero',
          },
        ],
      },
    });
    const cardDialog = page.getByRole('dialog', { name: 'اطلاعات کارت مقصد' });
    await expect(cardDialog).toBeVisible();
    await cardDialog.getByRole('button', { name: 'پرداخت انجام شد؛ ثبت رسید' }).click();
    await page.locator('input[type="file"]').setInputFiles({
      name: 'receipt.png',
      mimeType: 'image/png',
      buffer: Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl2nWQAAAAASUVORK5CYII=',
        'base64',
      ),
    });
    await page.getByRole('button', { name: 'ثبت نهایی رسید' }).click();

    await expect(page).toHaveURL(/\/payment\/result\?orderId=.*&receipt=1/);
    await expect(page.getByText('رسید با موفقیت ثبت شد')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'رسید پرداخت شما دریافت شد' })).toBeVisible();
    await expectNoHorizontalOverflow(page);
    await expect(page.getByText('HS-E۲E-۱۰۰۱', { exact: true }).first()).toBeVisible();

    await page.getByRole('link', { name: 'پیگیری وضعیت رسید' }).click();
    await expect(page).toHaveURL(/\/account\/orders\/30000000-0000-4000-8000-000000000001$/);
    await expect(page.getByRole('heading', { name: 'جزئیات سفارش' })).toBeVisible();
    await expectNoHorizontalOverflow(page);
    await expect(page.getByText('در انتظار بررسی رسید').first()).toBeVisible();
    await expect(page.getByRole('heading', { name: 'روند سفارش' })).toBeVisible();
  });

  await test.step('opens the private invoice inline and downloads it as a PDF', async () => {
    const print = page.getByRole('link', { name: 'مشاهده و چاپ فاکتور' });
    const href = await print.getAttribute('href');
    expect(href).toBe('/api/orders/30000000-0000-4000-8000-000000000001/invoice');
    await expect(print).toHaveAttribute('target', '_blank');
    expect((await request.get(href!)).status()).toBe(401);
    const inline = await page.request.get(href!);
    expect(inline.status()).toBe(200);
    expect(inline.headers()).toMatchObject({
      'cache-control': 'private, no-store',
      'content-disposition': 'inline; filename="invoice-HS-E2E-1001.pdf"',
      'content-type': 'application/pdf',
    });
    expect((await inline.body()).subarray(0, 5).toString()).toBe('%PDF-');
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('link', { name: 'دانلود فاکتور PDF' }).click(),
    ]);
    expect(download.suggestedFilename()).toBe('invoice-HS-E2E-1001.pdf');
    expect(await download.failure()).toBeNull();
  });

  await test.step('count only verified purchases across refresh and repeat confirmation', async () => {
    await expect
      .poll(funnelNames)
      .toEqual(expect.arrayContaining(['add_to_cart', 'begin_checkout', 'order_submitted']));
    expect(await funnelNames()).not.toContain('purchase_confirmed');

    const approveReceipt = async () => {
      const response = await request.post('http://127.0.0.1:4311/__e2e/approve-receipt');
      expect(response.ok()).toBeTruthy();
    };
    const purchaseCount = async () =>
      (await funnelNames()).filter((name) => name === 'purchase_confirmed').length;
    await approveReceipt();
    await page.reload();
    await expect.poll(purchaseCount).toBe(1);

    await approveReceipt();
    await page.goto('/payment/result?orderId=30000000-0000-4000-8000-000000000001');
    await expect(page.getByRole('heading', { name: 'خرید شما با موفقیت تکمیل شد' })).toBeVisible();
    await waitForClientHydration(page);
    await expect.poll(purchaseCount).toBe(1);
  });

  await test.step('remove measurement data when consent is withdrawn', async () => {
    await page.goto('/privacy');
    const consent = page.getByRole('checkbox', { name: 'اجازهٔ ثبت آمار بازدید و خرید' });
    await expect(consent).toBeChecked();
    await consent.uncheck();
    await expect.poll(funnelNames).toEqual([]);
    await expect
      .poll(() => page.evaluate(() => localStorage.getItem('hamidian-attribution-v1')))
      .toBeNull();
  });
});
