import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { CheckoutFlow } from '@/components/checkout/checkout-flow';
import { formatTomanPrice } from '@/lib/catalog/presentation';
import type { CartItem } from '@/lib/cart/cart-state';
import type { PublicShippingOption } from '@/lib/shipping/public-shipping-pricing';

const cartItem: CartItem = {
  key: 'variant-1:NONE',
  variantId: '11111111-1111-4111-8111-111111111111',
  productSlug: 'silver-ring',
  productName: 'انگشتر نقره',
  variantLabel: 'سایز: ۵۴',
  media: null,
  unitSalePriceToman: 800_000,
  unitCompareAtPriceToman: 1_000_000,
  platingType: null,
  unitPlatingPriceToman: 0,
  platingLeadTimeDays: 0,
  quantity: 1,
  maxQuantity: 4,
};

const freeShipping = {
  mode: 'FREE',
  baseCostToman: 0,
  thresholdToman: null,
  discountedCostToman: null,
} as const;

const shippingOptions: readonly PublicShippingOption[] = [
  {
    id: '44444444-4444-4444-8444-444444444441',
    name: 'پست پیشتاز',
    subtitle: 'ارسال اقتصادی با پوشش سراسری کشور',
    logo: null,
    pricingMode: 'FREE',
    baseCostToman: 0,
    thresholdToman: null,
    discountedCostToman: null,
    serviceArea: 'NATIONWIDE',
  },
  {
    id: '44444444-4444-4444-8444-444444444442',
    name: 'ماهکس',
    subtitle: 'تحویل سریع‌تر با رهگیری آنلاین مرسوله',
    logo: null,
    pricingMode: 'FIXED',
    baseCostToman: 70_000,
    thresholdToman: null,
    discountedCostToman: null,
    serviceArea: 'NATIONWIDE',
  },
];

const { clearCart, routerPush } = vi.hoisted(() => ({
  clearCart: vi.fn(),
  routerPush: vi.fn(),
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: routerPush }),
}));

vi.mock('@/lib/cart/use-cart-review', () => ({
  useCartReview: () => ({ checking: false, unavailable: false, error: false, removed: 0 }),
}));

vi.mock('@/lib/cart/cart-store', () => ({
  useCart: () => ({
    items: [cartItem],
    itemCount: 1,
    subtotalToman: 800_000,
    clearCart,
  }),
}));

function jsonResponse(payload: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => payload,
  } as Response;
}

describe('CheckoutFlow price integrity', () => {
  beforeEach(() => {
    clearCart.mockReset();
    routerPush.mockReset();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('requires explicit confirmation before paying a changed server total', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);

      if (url === '/api/auth/me') {
        return jsonResponse({ phone: '09120000000' });
      }

      if (url === '/api/profile/addresses') {
        return jsonResponse([
          {
            id: '33333333-3333-4333-8333-333333333333',
            title: 'خانه',
            recipientName: 'امیر حمیدیان',
            phone: '+989120000000',
            province: 'تهران',
            city: 'تهران',
            addressLine: 'خیابان نمونه، پلاک ۱',
            postalCode: '1234567890',
            isDefault: true,
          },
        ]);
      }

      if (url === '/api/checkout/card-to-card') {
        return jsonResponse({
          enabled: true,
          cardNumber: '6037991234567890',
          ibanNumber: '820540102680020817909002',
          holderName: 'گالری حمدیان',
          bankName: 'بانک ملی',
        });
      }

      if (url === '/api/checkout/payment-gateways') {
        return jsonResponse([
          { provider: 'irandargah', displayName: 'ایران‌درگاه', sortOrder: 10 },
        ]);
      }

      if (url === '/api/checkout/order') {
        return jsonResponse({
          id: '22222222-2222-4222-8222-222222222222',
          orderNumber: 'HS-TEST',
          shippingTotalToman: 50_000,
          grandTotalToman: 850_000,
        });
      }

      throw new Error(`Unexpected request: ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    render(<CheckoutFlow shippingOptions={shippingOptions} />);

    await screen.findByText('اطلاعات ارسال');
    await screen.findByText('آدرس پیش‌فرض');
    expect(screen.getByText('ارسال اقتصادی با پوشش سراسری کشور')).toBeInTheDocument();
    expect(screen.getByText('تحویل سریع‌تر با رهگیری آنلاین مرسوله')).toBeInTheDocument();
    expect(screen.getAllByText('هزینه ارسال:')).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: 'ادامه و پرداخت' }));
    const cardToCardRadio = screen.getByRole('radio', { name: /پرداخت کارت‌به‌کارت/ });
    await waitFor(() => expect(cardToCardRadio).toBeEnabled());
    fireEvent.click(cardToCardRadio);
    fireEvent.click(screen.getByRole('button', { name: 'ثبت سفارش و پرداخت کارت‌به‌کارت' }));

    const priceAlert = await screen.findByRole('alert');
    expect(priceAlert).toHaveTextContent('مبلغ جدید را بررسی و تأیید کنید.');
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/checkout/order',
      expect.objectContaining({
        body: expect.stringContaining(shippingOptions[0]!.id),
      }),
    );
    expect(
      screen.queryByRole('button', { name: 'بازگشت به اطلاعات ارسال' }),
    ).not.toBeInTheDocument();
    expect(
      screen
        .getAllByText(formatTomanPrice(800_000))
        .some((element) => element.classList.contains('line-through')),
    ).toBe(true);
    expect(screen.getByText(formatTomanPrice(850_000))).toBeInTheDocument();
    expect(
      fetchMock.mock.calls.filter(([input]) => String(input) === '/api/checkout/payment'),
    ).toHaveLength(0);

    fireEvent.click(screen.getByRole('button', { name: 'تأیید مبلغ جدید و پرداخت' }));

    expect(await screen.findByRole('dialog', { name: 'اطلاعات کارت مقصد' })).toBeInTheDocument();
    expect(
      fetchMock.mock.calls.filter(([input]) => String(input) === '/api/checkout/order'),
    ).toHaveLength(1);
    expect(clearCart).not.toHaveBeenCalled();
  });

  it('distinguishes an unavailable API from an expired session without discarding the cart', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse({ message: 'unavailable' }, 503)),
    );
    const unavailable = render(<CheckoutFlow shippingPricing={freeShipping} />);

    expect(await screen.findByText('اتصال به سرویس برقرار نشد')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'بازگشت به سبد خرید' })).toHaveAttribute(
      'href',
      '/cart',
    );
    expect(clearCart).not.toHaveBeenCalled();
    unavailable.unmount();

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse({ message: 'Unauthorized' }, 401)),
    );
    render(<CheckoutFlow shippingPricing={freeShipping} />);

    expect(await screen.findByText('نشست شما منقضی شده است')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'ورود یا ثبت‌نام' })).toBeInTheDocument();
    expect(clearCart).not.toHaveBeenCalled();
  });

  it('keeps the first step on address validation while using the cart-only estimate', async () => {
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      switch (String(input)) {
        case '/api/auth/me':
          return jsonResponse({ phone: '09120000000' });
        case '/api/profile/addresses':
        case '/api/checkout/payment-gateways':
          return jsonResponse([]);
        case '/api/checkout/card-to-card':
          return jsonResponse({ enabled: false });
        case '/api/wallet':
          return jsonResponse({ availableToman: 500_000, pendingToman: 0, reservedToman: 0 });
        case '/api/cart/wallet-estimate':
          return jsonResponse({ walletAppliedToman: 150_000 });
        default:
          throw new Error('Unexpected request.');
      }
    });
    vi.stubGlobal('fetch', fetchMock);
    render(<CheckoutFlow shippingOptions={shippingOptions} />);

    await waitFor(() =>
      expect(fetchMock.mock.calls.some(([input]) => input === '/api/cart/wallet-estimate')).toBe(
        true,
      ),
    );
    expect(screen.queryByRole('heading', { name: 'اعتبار کیف پول' })).not.toBeInTheDocument();
    expect(screen.queryByText('اعتبار مصرف‌شده از کیف پول')).not.toBeInTheDocument();
    expect(fetchMock.mock.calls.some(([input]) => input === '/api/checkout/price-quote')).toBe(
      false,
    );
  });

  it.each(['coupon', 'wallet-maximum', 'wallet-custom', 'offer-v2'] as const)(
    'shows the quoted %s total before creating an order and asks for a fresh quote on conflict',
    async (pricing) => {
      const v2 = pricing === 'offer-v2';
      const useWallet = pricing === 'wallet-maximum' || pricing === 'wallet-custom';
      const custom = pricing === 'wallet-custom';
      let quoteCount = 0;
      const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
        const url = String(input);
        if (url === '/api/auth/me') return jsonResponse({ phone: '09120000000' });
        if (url === '/api/profile/addresses') {
          return jsonResponse([
            {
              id: '33333333-3333-4333-8333-333333333333',
              title: 'خانه',
              recipientName: 'خریدار',
              phone: '09120000000',
              province: 'تهران',
              city: 'تهران',
              addressLine: 'خیابان اصلی',
              postalCode: '1234567890',
              isDefault: true,
            },
          ]);
        }
        if (url === '/api/checkout/payment-gateways') {
          return jsonResponse([
            { provider: 'irandargah', displayName: 'ایران‌درگاه', sortOrder: 10 },
          ]);
        }
        if (url === '/api/checkout/card-to-card') return jsonResponse({ enabled: false });
        if (url === '/api/wallet')
          return jsonResponse({
            availableToman: useWallet ? 150_000 : 0,
            pendingToman: 0,
            reservedToman: 0,
          });
        if (url === '/api/checkout/price-quote') {
          quoteCount += 1;
          const body = JSON.parse(String(init?.body)) as { walletRequestedToman?: number };
          const applied = useWallet ? (body.walletRequestedToman ?? 125_000) : 0;
          return jsonResponse({
            quoteToken: v2 ? `signed-v2-${quoteCount}` : 'signed-quote',
            expiresAt: new Date(Date.now() + 60_000).toISOString(),
            merchandiseTotalToman: 800_000,
            platingTotalToman: 0,
            discountTotalToman: useWallet ? 0 : 100_000,
            shippingTotalToman: 0,
            shippingDiscountToman: 0,
            walletAppliedToman: applied,
            ...(useWallet
              ? { walletMaximumToman: 125_000, walletRedemptionBaseToman: 800_000 }
              : {}),
            payableToman: useWallet ? 800_000 - applied : 700_000,
            campaignName: useWallet ? null : 'خرید زمستان',
            ...(v2
              ? {
                  quoteVersion: 2,
                  couponStatus: 'BETTER_OFFER',
                  offerPlan: {
                    offers: [
                      {
                        campaignId: 'auto',
                        name: 'خرید زمستان',
                        merchandiseDiscountToman: 100_000,
                        shippingDiscountToman: 0,
                        items: [],
                      },
                    ],
                    ordinaryItems: [
                      {
                        lineId: 'ring',
                        variantId: 'ring',
                        quantity: 1,
                        unitRegularToman: 800_000,
                        quotaLimited: true,
                      },
                    ],
                    quotaLimited: true,
                  },
                }
              : {}),
          });
        }
        if (url === '/api/checkout/order') {
          return jsonResponse(
            { error: { code: 'ORDER_PRICE_QUOTE_CHANGED', message: 'Quote expired.' } },
            409,
          );
        }
        throw new Error('Unexpected request.');
      });
      vi.stubGlobal('fetch', fetchMock);
      render(<CheckoutFlow shippingOptions={shippingOptions} promotionsAvailable={!useWallet} />);
      await screen.findByText('آدرس پیش‌فرض');
      fireEvent.click(screen.getByRole('button', { name: 'ادامه و پرداخت' }));
      await screen.findByText('پرداخت امن و آنلاین از طریق ایران‌درگاه');
      if (useWallet) {
        await screen.findByText(formatTomanPrice(125_000));
        expect(screen.queryByText('اعتبار مصرف‌شده از کیف پول')).not.toBeInTheDocument();
        fireEvent.click(screen.getByRole('switch', { name: 'استفاده از حداکثر اعتبار کیف پول' }));
        expect(screen.getByText('اعتبار مصرف‌شده از کیف پول')).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'بررسی مبلغ نهایی' })).not.toBeInTheDocument();
        if (custom) {
          fireEvent.click(screen.getByRole('checkbox', { name: 'می‌خواهم مبلغ کمتری مصرف کنم' }));
          const amount = screen.getByRole('textbox', { name: 'مبلغ دلخواه مصرف اعتبار (تومان)' });
          fireEvent.change(amount, { target: { value: '۱۳۰۰۰۰' } });
          expect(amount).toHaveAttribute('aria-invalid', 'true');
          fireEvent.change(amount, { target: { value: '۱۰۰۰۰۰' } });
          expect(amount).toHaveValue('۱۰۰٬۰۰۰');
          expect(screen.getByText('صد هزار تومان')).toBeInTheDocument();
          expect(screen.queryByText('اعتبار مصرف‌شده از کیف پول')).not.toBeInTheDocument();
        }
      } else {
        fireEvent.change(screen.getByRole('textbox', { name: 'کد تخفیف' }), {
          target: { value: 'WINTER' },
        });
      }
      if (!useWallet || custom)
        fireEvent.click(screen.getByRole('button', { name: 'بررسی مبلغ نهایی' }));
      expect(
        await screen.findByText(formatTomanPrice(pricing === 'wallet-maximum' ? 675_000 : 700_000)),
      ).toBeInTheDocument();
      expect(fetchMock.mock.calls.some(([input]) => String(input) === '/api/checkout/order')).toBe(
        false,
      );
      if (v2) {
        expect(
          screen.getByText('پیشنهاد دیگری مبلغ کمتری داشت و کد تخفیف اعمال نشد.'),
        ).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'ثبت سفارش و پرداخت' }));
        expect(
          await screen.findByText('خرید تعداد مازاد سهمیه با قیمت عادی را تأیید کنید.'),
        ).toBeInTheDocument();
        expect(
          fetchMock.mock.calls.some(([input]) => String(input) === '/api/checkout/order'),
        ).toBe(false);
        fireEvent.click(screen.getByRole('checkbox', { name: /واحدهای مازاد سهمیه/ }));
      }
      fireEvent.click(screen.getByRole('button', { name: 'ثبت سفارش و پرداخت' }));
      expect(
        await screen.findByText(useWallet ? /اعتبار تغییر کرده/ : /قیمت یا شرایط تخفیف تغییر کرده/),
      ).toBeInTheDocument();
      const call = fetchMock.mock.calls.find(([input]) => String(input) === '/api/checkout/order');
      expect(JSON.parse(String(call?.[1]?.body))).toMatchObject({
        quoteToken: v2 ? 'signed-v2-1' : 'signed-quote',
        ...(v2 ? { confirmOrdinaryPrice: true } : {}),
        ...(useWallet
          ? { useWalletCredit: true, ...(custom ? { walletRequestedToman: 100_000 } : {}) }
          : { couponCode: 'WINTER' }),
      });
      if (pricing === 'wallet-maximum') {
        expect(JSON.parse(String(call?.[1]?.body))).not.toHaveProperty('walletRequestedToman');
      }
      expect(
        fetchMock.mock.calls.some(([input]) => String(input) === '/api/checkout/payment'),
      ).toBe(false);
      if (v2) {
        fireEvent.click(screen.getByRole('button', { name: 'بررسی مبلغ نهایی' }));
        expect(
          await screen.findByRole('checkbox', { name: /واحدهای مازاد سهمیه/ }),
        ).not.toBeChecked();
        expect(
          fetchMock.mock.calls.filter(([input]) => String(input) === '/api/checkout/order'),
        ).toHaveLength(1);
      }
    },
  );

  it('requires a cart review when a stored variant was deleted or its stock changed', async () => {
    for (const response of [
      jsonResponse({ error: { code: 'NOT_FOUND', message: 'Variant not found.' } }, 404),
      jsonResponse({ error: { code: 'INVENTORY_NOT_AVAILABLE', message: 'No stock.' } }, 409),
    ]) {
      const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === '/api/auth/me') return jsonResponse({ phone: '09120000000' });
        if (url === '/api/profile/addresses')
          return jsonResponse([
            {
              id: '33333333-3333-4333-8333-333333333333',
              title: 'خانه',
              recipientName: 'خریدار',
              phone: '09120000000',
              province: 'تهران',
              city: 'تهران',
              addressLine: 'خیابان اصلی',
              postalCode: '1234567890',
              isDefault: true,
            },
          ]);
        if (url === '/api/checkout/payment-gateways') {
          return jsonResponse([
            { provider: 'irandargah', displayName: 'ایران‌درگاه', sortOrder: 10 },
          ]);
        }
        if (url === '/api/checkout/order') return response;
        throw new Error(`Unexpected request: ${url}`);
      });
      vi.stubGlobal('fetch', fetchMock);
      const rendered = render(<CheckoutFlow shippingPricing={freeShipping} />);

      await screen.findByText('آدرس پیش‌فرض');
      fireEvent.click(screen.getByRole('button', { name: 'ادامه و پرداخت' }));
      await screen.findByText('پرداخت امن و آنلاین از طریق ایران‌درگاه');
      fireEvent.click(screen.getByRole('button', { name: 'ثبت سفارش و پرداخت' }));

      expect(await screen.findByText(/محصول، موجودی یا آدرس ذخیره‌شده/)).toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'بازبینی و اصلاح سبد خرید' })).toHaveAttribute(
        'href',
        '/cart',
      );
      expect(screen.queryByRole('button', { name: 'ثبت سفارش و پرداخت' })).not.toBeInTheDocument();
      expect(
        fetchMock.mock.calls.some(([input]) => String(input) === '/api/checkout/payment'),
      ).toBe(false);
      expect(clearCart).not.toHaveBeenCalled();
      rendered.unmount();
    }
  });

  it('selects IranDargah by default when the API reports it as available', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === '/api/auth/me') return jsonResponse({ phone: '09120000000' });
      if (url === '/api/profile/addresses')
        return jsonResponse([
          {
            id: '33333333-3333-4333-8333-333333333333',
            title: 'خانه',
            recipientName: 'خریدار',
            phone: '09120000000',
            province: 'تهران',
            city: 'تهران',
            addressLine: 'خیابان اصلی',
            postalCode: '1234567890',
            isDefault: true,
          },
        ]);
      if (url === '/api/checkout/card-to-card') {
        return jsonResponse({
          enabled: true,
          cardNumber: '6037991234567890',
          ibanNumber: '820540102680020817909002',
          holderName: 'گالری حمدیان',
          bankName: 'بانک ملی',
        });
      }
      if (url === '/api/checkout/payment-gateways') {
        return jsonResponse([
          { provider: 'irandargah', displayName: 'ایران‌درگاه', sortOrder: 10 },
        ]);
      }
      throw new Error(`Unexpected request: ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);
    render(<CheckoutFlow shippingPricing={freeShipping} />);

    await screen.findByText('آدرس پیش‌فرض');
    fireEvent.click(screen.getByRole('button', { name: 'ادامه و پرداخت' }));
    await screen.findByText('پرداخت امن و آنلاین از طریق ایران‌درگاه');
    const paymentRadios = screen.getAllByRole('radio');
    expect(paymentRadios).toHaveLength(2);
    expect(paymentRadios[0]).toBeEnabled();
    expect(screen.getByText('پرداخت امن و آنلاین از طریق ایران‌درگاه')).toBeInTheDocument();
    expect(paymentRadios[0]).toBeChecked();
    expect(screen.getByRole('button', { name: 'ثبت سفارش و پرداخت' })).toBeInTheDocument();
    fireEvent.click(paymentRadios[1]!);
    expect(paymentRadios[1]).toBeChecked();
    fireEvent.click(screen.getByRole('button', { name: 'بازگشت به اطلاعات ارسال' }));
    expect(screen.getByText('آدرس پیش‌فرض')).toBeInTheDocument();
    fireEvent.change(screen.getByRole('textbox', { name: 'توضیحات سفارش یا تحویل' }), {
      target: { value: 'زنگ بزنید' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'ادامه و پرداخت' }));
    expect(screen.getByRole('radio', { name: /پرداخت کارت‌به‌کارت/ })).toBeChecked();
    fireEvent.click(screen.getByRole('button', { name: 'بازگشت به اطلاعات ارسال' }));
    expect(screen.getByRole('textbox', { name: 'توضیحات سفارش یا تحویل' })).toHaveValue(
      'زنگ بزنید',
    );
    fireEvent.click(screen.getByRole('button', { name: 'ادامه و پرداخت' }));
    expect(
      screen.getByRole('button', { name: 'ثبت سفارش و پرداخت کارت‌به‌کارت' }),
    ).toBeInTheDocument();
  });
});
