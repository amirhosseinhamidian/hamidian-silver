'use client';

import type { components } from '@hamidian/contracts';
import { persianIntegerToWords } from '@hamidian/locale';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';

import {
  CardToCardPaymentModal,
  type CardToCardSettings,
} from '@/components/checkout/card-to-card-payment-modal';
import { CheckoutClubNotices } from '@/components/checkout/checkout-club-notices';
import { GatewayVpnWarning } from '@/components/checkout/gateway-vpn-warning';
import {
  useCheckoutWalletPreview,
  type CheckoutPriceQuote,
} from '@/components/checkout/use-checkout-wallet-preview';
import { Button, ButtonLink } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { Input, Textarea } from '@/components/ui/form-control';
import { FormField } from '@/components/ui/form-field';
import { Select } from '@/components/ui/select';
import { useWalletBalance } from '@/components/wallet/use-wallet-balance';
import { trackBeginCheckout } from '@/lib/analytics/commerce-events';
import { giftFinderVisitForOrder, trackFunnelEvent } from '@/lib/analytics/funnel-tracker';
import { growthDevice } from '@/lib/analytics/growth-measurement';
import { submittedOrderEvent } from '@/lib/analytics/order-funnel';
import { attributionForOrder } from '@/lib/analytics/session-attribution';
import { AUTHENTICATION_SUCCEEDED_EVENT, openAuthModal } from '@/lib/auth/events';
import { formatShippingToman, formatTomanPrice } from '@/lib/catalog/presentation';
import { useCart } from '@/lib/cart/cart-store';
import { useCartReview } from '@/lib/cart/use-cart-review';
import { CartCalculatingNotice, CartReviewNotice } from '@/components/cart/cart-review-notice';
import { CartLinePricing } from '@/components/cart/cart-line-pricing';
import { buildCreateOrderBody } from '@/lib/checkout/checkout-payload';
import { walletReason } from '@/lib/wallet/wallet-presentation';
import { cityOptionsFor, PROVINCE_OPTIONS } from '@/lib/checkout/iran-locations';
import {
  calculateShippingOptionCost,
  calculatePublicShippingCost,
  shippingOptionSupportsDestination,
  type PublicShippingOption,
  type PublicShippingPricing,
} from '@/lib/shipping/public-shipping-pricing';

import {
  AddressRecipientFields,
  addressRecipient,
  addressRecipientErrors,
  completeAddressIdentity,
  recipientDraft,
  type RecipientProfile,
} from '@/components/account/address-recipient-fields';

type CurrentUser = components['schemas']['CurrentUserResponseDto'];
type CustomerOrderDetail = components['schemas']['CustomerOrderDetailDto'] & {
  referralDiscountToman?: number;
};
type PaymentInitiationResponse = components['schemas']['PaymentInitiationResponseDto'];
type AuthState =
  | { status: 'checking' }
  | { status: 'anonymous'; expired: boolean }
  | { status: 'unavailable' }
  | { status: 'forbidden' }
  | { status: 'authenticated'; user: CurrentUser };
type CheckoutPriceChange = Readonly<{ previousTotalToman: number; orderTotalToman: number }>;
type PaymentMethod = 'gateway' | 'card_to_card';
type WalletCreditMode = 'off' | 'maximum' | 'custom';
type AvailablePaymentGateway = Readonly<{
  provider: string;
  displayName: string;
  sortOrder: number;
}>;

type UserAddress = Readonly<{
  id: string;
  title: string;
  recipientName: string;
  phone: string;
  province: string;
  city: string;
  addressLine: string;
  postalCode: string;
  isDefault: boolean;
}>;
type AddressFields = Omit<UserAddress, 'id' | 'isDefault' | 'recipientName' | 'phone'>;

const NEW_ADDRESS_VALUE = '__new_address__';
const CUSTOMER_NOTE_MAX_LENGTH = 1000;
const PERSIAN_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
const ARABIC_DIGITS = '٠١٢٣٤٥٦٧٨٩';
const PERSIAN_INTEGER_FORMATTER = new Intl.NumberFormat('fa-IR');

function toAsciiDigits(value: string): string {
  return [...value]
    .map((character) => {
      const persianIndex = PERSIAN_DIGITS.indexOf(character);
      if (persianIndex >= 0) return String(persianIndex);
      const arabicIndex = ARABIC_DIGITS.indexOf(character);
      return arabicIndex >= 0 ? String(arabicIndex) : character;
    })
    .join('');
}

function toPersianDigits(value: string): string {
  return value.replace(/\d/g, (digit) => PERSIAN_DIGITS[Number(digit)] ?? digit);
}

function digitsOnly(value: string, maxLength: number): string {
  return toAsciiDigits(value).replace(/\D/g, '').slice(0, maxLength);
}

function emptyAddress(): AddressFields {
  return {
    title: '',
    province: '',
    city: '',
    addressLine: '',
    postalCode: '',
  };
}

function isUserAddress(value: unknown): value is UserAddress {
  if (!value || typeof value !== 'object') return false;
  const address = value as Partial<UserAddress>;
  return (
    typeof address.id === 'string' &&
    typeof address.title === 'string' &&
    typeof address.recipientName === 'string' &&
    typeof address.phone === 'string' &&
    typeof address.province === 'string' &&
    typeof address.city === 'string' &&
    typeof address.addressLine === 'string' &&
    typeof address.postalCode === 'string' &&
    typeof address.isDefault === 'boolean'
  );
}

async function readError(response: Response): Promise<{ message: string; code: string | null }> {
  if (response.status === 401) {
    return { message: 'نشست شما منقضی شده است. دوباره وارد شوید.', code: 'UNAUTHORIZED' };
  }
  if (response.status === 403) {
    return { message: 'اجازه انجام این عملیات را ندارید.', code: 'FORBIDDEN' };
  }
  if (response.status >= 500) {
    return { message: 'ارتباط با سرویس برقرار نشد. کمی بعد دوباره تلاش کنید.', code: null };
  }
  try {
    const payload = (await response.json()) as {
      message?: string | string[];
      error?: { code?: string; message?: string | string[] };
    };
    const message = payload.error?.message ?? payload.message;
    if (Array.isArray(message)) {
      return { message: message.join('، '), code: payload.error?.code ?? null };
    }
    if (typeof message === 'string' && message) {
      return { message, code: payload.error?.code ?? null };
    }
  } catch {
    // Use the generic message below.
  }
  return { message: 'امکان انجام درخواست وجود ندارد. دوباره تلاش کنید.', code: null };
}

export function CheckoutFlow({
  shippingPricing = null,
  shippingOptions = [],
  promotionsAvailable = false,
  referralAvailable = false,
}: Readonly<{
  shippingPricing?: PublicShippingPricing | null;
  shippingOptions?: readonly PublicShippingOption[];
  promotionsAvailable?: boolean;
  referralAvailable?: boolean;
}>) {
  const router = useRouter();
  const { items, itemCount, subtotalToman, clearCart, recoveredCart } = useCart();
  const [step, setStep] = useState<'delivery' | 'payment'>('delivery');
  const stepHeading = useRef<HTMLHeadingElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const [validateDelivery, setValidateDelivery] = useState(false);
  const shippingSubmitLock = useRef(false);
  const checkoutSubmitLock = useRef(false);
  const [identity, setIdentity] = useState<RecipientProfile | null>(null);
  const [identityAttempt, setIdentityAttempt] = useState(0);
  const [identityError, setIdentityError] = useState(false);
  const [recipient, setRecipient] = useState(() => recipientDraft());
  const [auth, setAuth] = useState<AuthState>({ status: 'checking' });
  const wallet = useWalletBalance(auth.status === 'authenticated');
  const [addresses, setAddresses] = useState<UserAddress[]>([]);
  const [addressesLoading, setAddressesLoading] = useState(true);
  const [addressError, setAddressError] = useState<string | null>(null);
  const [selectedAddressId, setSelectedAddressId] = useState(NEW_ADDRESS_VALUE);
  const [addressFields, setAddressFields] = useState<AddressFields>(() => emptyAddress());
  const [saveAddress, setSaveAddress] = useState(true);
  const [checkoutLoading, setCheckoutLoading] = useState(false);
  const [quoteLoading, setQuoteLoading] = useState(false);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const [pendingOrderId, setPendingOrderId] = useState<string | null>(null);
  const review = useCartReview(items, !pendingOrderId);
  const [pendingOrderTotalToman, setPendingOrderTotalToman] = useState<number | null>(null);
  const [pendingOrderShippingToman, setPendingOrderShippingToman] = useState<number | null>(null);
  const [pendingReferralDiscountToman, setPendingReferralDiscountToman] = useState(0);
  const [pendingWalletAppliedToman, setPendingWalletAppliedToman] = useState(0);
  const [priceChange, setPriceChange] = useState<CheckoutPriceChange | null>(null);
  const [completedOrderNumber, setCompletedOrderNumber] = useState<string | null>(null);
  const [staleCart, setStaleCart] = useState(false);
  const [quotaUnavailable, setQuotaUnavailable] = useState(false);
  const [uncertainCheckout, setUncertainCheckout] = useState<'order' | 'payment' | null>(null);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('gateway');
  const [shippingCarrierId, setShippingCarrierId] = useState(shippingOptions[0]?.id ?? '');
  const [cardToCardSettings, setCardToCardSettings] = useState<CardToCardSettings | null>(null);
  const [bankGateway, setBankGateway] = useState<AvailablePaymentGateway | null>(null);
  const [cardToCardOrder, setCardToCardOrder] = useState<{
    id: string;
    number: string;
    amountToman: number;
  } | null>(null);
  const [cardToCardModalOpen, setCardToCardModalOpen] = useState(false);
  const [customerNote, setCustomerNote] = useState('');
  const [couponCode, setCouponCode] = useState('');
  const [walletMode, setWalletMode] = useState<WalletCreditMode>('off');
  const [walletAmount, setWalletAmount] = useState('');
  const [useReferralCredit, setUseReferralCredit] = useState(true);
  const [quote, setQuote] = useState<{ key: string; quote: CheckoutPriceQuote } | null>(null);
  const [ordinaryConsentToken, setOrdinaryConsentToken] = useState<string | null>(null);
  const paymentIdempotencyKey = useRef<string | null>(null);
  const availableWalletToman =
    wallet.state.status === 'ready' ? wallet.state.balance.availableToman : 0;
  const useWalletCredit = walletMode !== 'off';
  const requestedWalletToman = walletAmount ? Number(walletAmount) : undefined;

  const selectedAddress = useMemo(
    () => addresses.find(({ id }) => id === selectedAddressId) ?? null,
    [addresses, selectedAddressId],
  );
  const provinceOptions = useMemo(() => {
    if (
      !addressFields.province ||
      PROVINCE_OPTIONS.some(({ value }) => value === addressFields.province)
    ) {
      return PROVINCE_OPTIONS;
    }
    return [{ value: addressFields.province, label: addressFields.province }, ...PROVINCE_OPTIONS];
  }, [addressFields.province]);
  const cityOptions = useMemo(() => {
    const options = cityOptionsFor(addressFields.province);
    return !addressFields.city || options.some(({ value }) => value === addressFields.city)
      ? options
      : [{ value: addressFields.city, label: addressFields.city }, ...options];
  }, [addressFields.city, addressFields.province]);
  const shippingDestination = selectedAddress ?? addressFields;
  const availableShippingOptions = useMemo(
    () =>
      shippingOptions.filter((option) =>
        shippingOptionSupportsDestination(option, shippingDestination),
      ),
    [shippingDestination, shippingOptions],
  );
  const selectedShippingOption =
    availableShippingOptions.find((option) => option.id === shippingCarrierId) ??
    availableShippingOptions[0] ??
    null;
  const estimatedShippingToman = selectedShippingOption
    ? calculateShippingOptionCost(selectedShippingOption, subtotalToman)
    : shippingPricing
      ? calculatePublicShippingCost(shippingPricing, subtotalToman)
      : null;
  const estimatedTotalToman = subtotalToman + (estimatedShippingToman ?? 0);

  useEffect(() => {
    if (items.length === 0) return;
    void trackFunnelEvent(
      {
        name: 'begin_checkout',
        items: items.map((item) => ({
          productId: item.productSlug,
          variantId: item.variantId,
          quantity: item.quantity,
        })),
      },
      {
        publish: () =>
          trackBeginCheckout(
            subtotalToman,
            items.map((item) => ({
              itemId: item.productSlug,
              itemName: item.productName,
              variant: [item.variantLabel, item.platingType].filter(Boolean).join(' / '),
              priceToman: item.unitSalePriceToman + item.unitPlatingPriceToman,
              quantity: item.quantity,
            })),
          ),
      },
    );
  }, [items, subtotalToman]);

  useEffect(() => {
    let active = true;
    void fetch('/api/auth/me', { cache: 'no-store' })
      .then(async (response) => {
        if (!active) return;
        if (response.status === 401) return setAuth({ status: 'anonymous', expired: true });
        if (response.status === 403) return setAuth({ status: 'forbidden' });
        if (!response.ok) return setAuth({ status: 'unavailable' });
        const user = (await response.json()) as CurrentUser;
        setAuth({ status: 'authenticated', user });
      })
      .catch(() => active && setAuth({ status: 'unavailable' }));
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const resumeCheckout = () => window.location.reload();
    window.addEventListener(AUTHENTICATION_SUCCEEDED_EVENT, resumeCheckout);
    return () => window.removeEventListener(AUTHENTICATION_SUCCEEDED_EVENT, resumeCheckout);
  }, []);

  useEffect(() => {
    if (auth.status !== 'authenticated') return;
    let active = true;
    void fetch('/api/profile/addresses', { cache: 'no-store' })
      .then(async (response) => {
        if (!active) return;
        if (response.status === 401) return setAuth({ status: 'anonymous', expired: true });
        if (!response.ok) return setAddressError((await readError(response)).message);
        const payload: unknown = await response.json();
        const nextAddresses = Array.isArray(payload) ? payload.filter(isUserAddress) : [];
        setAddresses(nextAddresses);
        const preferred = nextAddresses.find(({ isDefault }) => isDefault) ?? nextAddresses[0];
        if (preferred) setSelectedAddressId(preferred.id);
      })
      .catch(() => active && setAddressError('دریافت آدرس‌های ذخیره‌شده انجام نشد.'))
      .finally(() => active && setAddressesLoading(false));
    return () => {
      active = false;
    };
  }, [auth.status]);

  useEffect(() => {
    if (auth.status !== 'authenticated') return;
    let active = true;

    void fetch('/api/checkout/payment-gateways', { cache: 'no-store' })
      .then(async (response) => {
        if (!active || !response.ok) return;
        const payload: unknown = await response.json();
        if (!Array.isArray(payload)) return;
        const iranDargah = payload.find((gateway): gateway is AvailablePaymentGateway =>
          Boolean(
            gateway &&
            typeof gateway === 'object' &&
            'provider' in gateway &&
            gateway.provider === 'irandargah' &&
            'displayName' in gateway &&
            typeof gateway.displayName === 'string' &&
            'sortOrder' in gateway &&
            typeof gateway.sortOrder === 'number',
          ),
        );
        if (iranDargah) setBankGateway(iranDargah);
      })
      .catch(() => undefined);

    return () => {
      active = false;
    };
  }, [auth.status]);

  useEffect(() => {
    if (auth.status !== 'authenticated') return;
    let active = true;

    void fetch('/api/checkout/card-to-card', { cache: 'no-store' })
      .then(async (response) => {
        if (!active || !response.ok) return;
        const payload = (await response.json()) as CardToCardSettings;
        if (
          typeof payload.enabled === 'boolean' &&
          (payload.cardNumber === null || typeof payload.cardNumber === 'string') &&
          (payload.ibanNumber === null || typeof payload.ibanNumber === 'string') &&
          (payload.holderName === null || typeof payload.holderName === 'string') &&
          (payload.bankName === null || typeof payload.bankName === 'string')
        ) {
          setCardToCardSettings(payload);
        }
      })
      .catch(() => undefined);

    return () => {
      active = false;
    };
  }, [auth.status]);

  function updateField<Key extends keyof AddressFields>(key: Key, value: AddressFields[Key]) {
    setAddressFields((current) => ({ ...current, [key]: value }));
  }

  function selectAddress(value: string) {
    if (!value) return;

    setSelectedAddressId(value);
    setCheckoutError(null);
  }

  const identityNeeded =
    auth.status === 'authenticated' && !addressesLoading && selectedAddressId === NEW_ADDRESS_VALUE;
  useEffect(() => {
    if (!identityNeeded) return;
    const controller = new AbortController();
    void fetch('/api/profile', { cache: 'no-store', signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error();
        const profile = (await response.json()) as RecipientProfile;
        if (!controller.signal.aborted) {
          setIdentity(profile);
          setIdentityError(false);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setIdentityError(true);
      });
    return () => controller.abort();
  }, [identityNeeded, identityAttempt]);

  function changeStep(next: 'delivery' | 'payment') {
    setStep(next);
    setCheckoutError(null);
    window.requestAnimationFrame(() => {
      stepHeading.current?.scrollIntoView?.({ block: 'start' });
      stepHeading.current?.focus({ preventScroll: true });
    });
  }

  async function saveNewAddress(): Promise<UserAddress | null> {
    const response = await fetch('/api/profile/addresses', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: addressFields.title.trim(),
        recipientName: addressRecipient(recipient, identity).recipientName,
        phone: addressRecipient(recipient, identity).phone,
        province: addressFields.province,
        city: addressFields.city,
        addressLine: addressFields.addressLine.trim(),
        postalCode: digitsOnly(addressFields.postalCode, 10),
      }),
    });
    if (!response.ok) {
      if (response.status === 401) setAuth({ status: 'anonymous', expired: true });
      setCheckoutError((await readError(response)).message);
      return null;
    }
    const payload: unknown = await response.json();
    if (!isUserAddress(payload)) {
      setCheckoutError('آدرس ذخیره شد اما پاسخ سرویس معتبر نبود. صفحه را دوباره بارگذاری کنید.');
      return null;
    }
    setAddresses((current) => [payload, ...current]);
    setSelectedAddressId(payload.id);
    return payload;
  }

  function orderDraft(addressId: string | undefined, mode = walletMode, includeNote = true) {
    const carrierId = selectedShippingOption?.id;
    const address = addressId
      ? { userAddressId: addressId }
      : {
          shippingAddress: {
            recipientName: addressRecipient(recipient, identity).recipientName,
            phone: addressRecipient(recipient, identity).phone,
            province: addressFields.province,
            city: addressFields.city,
            addressLine: addressFields.addressLine.trim(),
            postalCode: digitsOnly(addressFields.postalCode, 10),
          },
        };
    const base = buildCreateOrderBody(items, address, carrierId, includeNote ? customerNote : '');
    const coupon = couponCode.trim();
    return {
      ...base,
      ...(promotionsAvailable && coupon ? { couponCode: coupon } : {}),
      ...(mode !== 'off'
        ? {
            useWalletCredit: true,
            ...(mode === 'custom' && requestedWalletToman
              ? { walletRequestedToman: requestedWalletToman }
              : {}),
          }
        : {}),
      ...(referralAvailable && useReferralCredit ? { useReferralCredit: true } : {}),
      ...(recoveredCart
        ? { savedCartId: recoveredCart.cartId, savedCartRevision: recoveredCart.revision }
        : {}),
    };
  }

  const canPreviewWallet =
    auth.status === 'authenticated' &&
    !pendingOrderId &&
    !review.checking &&
    !review.error &&
    !review.unavailable &&
    items.length > 0 &&
    availableWalletToman > 0;
  const inlineAddressReady =
    addressRecipient(recipient, identity).recipientName.length >= 2 &&
    addressRecipient(recipient, identity).phone.length >= 10 &&
    addressFields.province.trim().length >= 2 &&
    addressFields.city.trim().length >= 2 &&
    addressFields.addressLine.trim().length >= 5 &&
    digitsOnly(addressFields.postalCode, 10).length === 10;
  const recipientErrors = addressRecipientErrors(recipient, identity);
  const addressErrors = {
    province: addressFields.province.trim().length < 2 ? 'استان را انتخاب کنید.' : undefined,
    city: addressFields.city.trim().length < 2 ? 'شهر را انتخاب کنید.' : undefined,
    postalCode:
      digitsOnly(addressFields.postalCode, 10).length !== 10
        ? 'کد پستی ۱۰ رقمی را وارد کنید.'
        : undefined,
    addressLine:
      addressFields.addressLine.trim().length < 5 ? 'نشانی کامل را وارد کنید.' : undefined,
    addressTitle:
      saveAddress && !addressFields.title.trim()
        ? 'برای ذخیرهٔ آدرس، عنوان آن را وارد کنید.'
        : undefined,
  };
  const canQuoteWallet =
    canPreviewWallet &&
    !addressesLoading &&
    Boolean(selectedAddress || inlineAddressReady) &&
    Boolean(selectedShippingOption || shippingPricing);
  const maximumDraft = canPreviewWallet ? orderDraft(selectedAddress?.id, 'maximum', false) : null;
  const pricingKey = JSON.stringify(
    items.map(({ unitSalePriceToman, unitPlatingPriceToman }) => [
      unitSalePriceToman,
      unitPlatingPriceToman,
    ]),
  );
  const walletPreview = useCheckoutWalletPreview(
    maximumDraft && canQuoteWallet ? JSON.stringify(maximumDraft) : null,
    maximumDraft && !canQuoteWallet ? JSON.stringify({ items: maximumDraft.items }) : null,
    availableWalletToman,
    pricingKey,
  );
  const maxWalletQuote = walletPreview.preview?.quote;
  const draftKey = JSON.stringify([orderDraft(selectedAddress?.id), pricingKey]);
  const currentQuote =
    quote?.key === draftKey ? quote.quote : walletMode === 'maximum' ? maxWalletQuote : undefined;
  const pricingPending =
    review.checking ||
    quoteLoading ||
    (step === 'payment' &&
      walletMode === 'maximum' &&
      canQuoteWallet &&
      !currentQuote &&
      walletPreview.preview === undefined);
  const walletMaximumToman =
    currentQuote?.walletMaximumToman ?? walletPreview.preview?.maximumToman;
  const redemptionBaseToman =
    currentQuote?.walletRedemptionBaseToman ?? maxWalletQuote?.walletRedemptionBaseToman;
  const customLimitToman = Math.min(
    maxWalletQuote?.walletMaximumToman ?? availableWalletToman,
    2_147_483_647,
  );
  const walletAmountError =
    walletMode === 'custom' &&
    requestedWalletToman !== undefined &&
    (requestedWalletToman < 1 || requestedWalletToman > customLimitToman)
      ? `مبلغی بین یک تومان و ${formatTomanPrice(customLimitToman)} وارد کنید.`
      : undefined;

  function selectWalletMode(mode: WalletCreditMode) {
    setWalletMode(mode);
    setWalletAmount('');
    setQuote(null);
    setCheckoutError(null);
  }

  async function continueToPayment() {
    if (shippingSubmitLock.current || addressesLoading || checkoutLoading) return;
    if (!selectedAddress) {
      const invalidRecipient = Object.entries(recipientErrors).find(([, error]) => error)?.[0];
      const invalidAddress = Object.entries(addressErrors).find(([, error]) => error)?.[0];
      const firstInvalid = invalidRecipient
        ? `checkout-recipient-${invalidRecipient}`
        : invalidAddress;
      if (firstInvalid) {
        setValidateDelivery(true);
        setCheckoutError(null);
        window.requestAnimationFrame(() => {
          const field = formRef.current?.querySelector<HTMLElement>(`#${firstInvalid}`);
          field?.focus({ preventScroll: true });
          field?.scrollIntoView?.({ block: 'center' });
        });
        return;
      }
    }
    if (!selectedShippingOption && !shippingPricing) {
      setCheckoutError('برای آدرس انتخاب‌شده یک روش ارسال انتخاب کنید.');
      return;
    }
    shippingSubmitLock.current = true;
    setCheckoutError(null);
    setCheckoutLoading(true);
    try {
      if (!selectedAddress) {
        const completed = await completeAddressIdentity(recipient, identity);
        setIdentity(completed);
      }
      changeStep('payment');
    } catch (error) {
      setCheckoutError(error instanceof Error ? error.message : 'آماده‌سازی آدرس انجام نشد.');
    } finally {
      shippingSubmitLock.current = false;
      setCheckoutLoading(false);
    }
  }

  async function submitCheckout(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pricingPending) return;
    if (step === 'delivery') {
      await continueToPayment();
      return;
    }
    if (checkoutSubmitLock.current || (!bankGateway && paymentMethod === 'gateway')) return;
    if (!selectedShippingOption && !shippingPricing) {
      setCheckoutError('برای آدرس انتخاب‌شده یک روش ارسال انتخاب کنید.');
      return;
    }
    if (
      auth.status !== 'authenticated' ||
      items.length === 0 ||
      checkoutLoading ||
      uncertainCheckout ||
      quotaUnavailable ||
      (!pendingOrderId && (review.checking || review.error || review.unavailable)) ||
      staleCart
    )
      return;
    if (
      !pendingOrderId &&
      walletMode === 'custom' &&
      (!requestedWalletToman || walletAmountError)
    ) {
      setCheckoutError(walletAmountError ?? 'مبلغ دلخواه مصرف اعتبار را وارد کنید.');
      return;
    }
    setCheckoutLoading(true);
    setCheckoutError(null);

    checkoutSubmitLock.current = true;
    let phase: 'quote' | 'order' | 'payment' = 'order';
    try {
      let orderId = pendingOrderId;
      let orderNumber = completedOrderNumber;
      let amountDueToman = pendingOrderTotalToman;
      if (!orderId) {
        let userAddressId = selectedAddress?.id;
        if (!userAddressId && saveAddress) {
          if (!addressFields.title.trim()) {
            setCheckoutError('برای ذخیره آدرس، یک عنوان مانند خانه یا محل کار وارد کنید.');
            return;
          }
          userAddressId = (await saveNewAddress())?.id;
          if (!userAddressId) return;
        }

        const orderBody = orderDraft(userAddressId);
        const quoteBody = JSON.stringify(orderBody);
        const quoteKey = JSON.stringify([orderBody, pricingKey]);
        // The signature binds the resolved address fields, including when the same address is saved.
        let agreedQuote = quote?.key === quoteKey ? quote.quote : currentQuote;
        if (
          (promotionsAvailable || useWalletCredit || referralAvailable || recoveredCart) &&
          (!agreedQuote || Date.parse(agreedQuote.expiresAt) <= Date.now())
        ) {
          phase = 'quote';
          setQuoteLoading(true);
          setQuote(null);
          const quoteResponse = await fetch('/api/checkout/price-quote', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: quoteBody,
          });
          if (!quoteResponse.ok) {
            if (quoteResponse.status === 401) setAuth({ status: 'anonymous', expired: true });
            if (quoteResponse.status === 422) {
              setCheckoutError(
                'محاسبهٔ ترکیب پیشنهادها ممکن نشد. تعداد اقلام را کمتر کنید یا کد تخفیف را بردارید.',
              );
              return;
            }
            if (recoveredCart && quoteResponse.status === 409) {
              setStaleCart(true);
              setCheckoutError('موجودی سبد بازیابی‌شده تغییر کرده است. دوباره سبد را بررسی کنید.');
              return;
            }
            setCheckoutError(
              quoteResponse.status === 400 && orderBody.couponCode
                ? 'کد تخفیف برای این سبد قابل استفاده نیست.'
                : 'قیمت پیشنهادی آماده نشد. سبد و روش ارسال را بررسی کنید.',
            );
            return;
          }
          const newQuote = (await quoteResponse.json()) as CheckoutPriceQuote;
          setQuoteLoading(false);
          if (!newQuote.quoteToken || !Number.isSafeInteger(newQuote.payableToman)) {
            setCheckoutError('مبلغ پیشنهادی معتبری دریافت نشد.');
            return;
          }
          if (walletMode === 'custom' && newQuote.walletAppliedToman !== requestedWalletToman) {
            walletPreview.refresh();
            setCheckoutError('سقف اعتبار تغییر کرده است. مبلغ دلخواه را دوباره بررسی کنید.');
            return;
          }
          setQuote({ key: quoteKey, quote: newQuote });
          if (
            newQuote.quoteVersion === 2 ||
            walletMode !== 'maximum' ||
            !agreedQuote ||
            newQuote.payableToman !== agreedQuote.payableToman ||
            newQuote.walletAppliedToman !== agreedQuote.walletAppliedToman ||
            newQuote.discountTotalToman !== agreedQuote.discountTotalToman ||
            newQuote.referralDiscountToman !== agreedQuote.referralDiscountToman ||
            newQuote.shippingTotalToman !== agreedQuote.shippingTotalToman ||
            newQuote.shippingDiscountToman !== agreedQuote.shippingDiscountToman
          ) {
            return;
          }
          agreedQuote = newQuote;
        }
        if (
          agreedQuote?.offerPlan?.quotaLimited &&
          ordinaryConsentToken !== agreedQuote.quoteToken
        ) {
          setCheckoutError('خرید تعداد مازاد سهمیه با قیمت عادی را تأیید کنید.');
          return;
        }
        const acquisition = attributionForOrder();
        const giftFinderVisitId = giftFinderVisitForOrder();
        const attribution = giftFinderVisitId
          ? { ...(acquisition ?? { version: 1, touches: [] }), giftFinderVisitId }
          : acquisition;
        const device = growthDevice();
        const orderResponse = await fetch('/api/checkout/order', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ...orderBody,
            ...(agreedQuote ? { quoteToken: agreedQuote.quoteToken } : {}),
            ...(agreedQuote?.offerPlan?.quotaLimited &&
            ordinaryConsentToken === agreedQuote.quoteToken
              ? { confirmOrdinaryPrice: true }
              : {}),
            ...(attribution ? { attribution } : {}),
            ...(device ? { growthDevice: device } : {}),
          }),
        });
        if (!orderResponse.ok) {
          if (orderResponse.status === 401) setAuth({ status: 'anonymous', expired: true });
          const orderError = await readError(orderResponse);
          if (
            orderError.code === 'ORDER_PRICE_QUOTE_CHANGED' ||
            orderError.code === 'WALLET_CREDIT_UNAVAILABLE'
          ) {
            setQuote(null);
            wallet.refresh();
            walletPreview.refresh();
            setCheckoutError(
              useWalletCredit
                ? 'قیمت، تخفیف یا اعتبار تغییر کرده است. مبلغ را دوباره بررسی کنید.'
                : 'قیمت یا شرایط تخفیف تغییر کرده است. مبلغ را دوباره بررسی کنید.',
            );
            return;
          }
          if (
            orderResponse.status === 404 ||
            (orderResponse.status === 409 &&
              ['INVENTORY_NOT_AVAILABLE', 'INVENTORY_STATE_CHANGED'].includes(
                orderError.code ?? '',
              ))
          ) {
            setStaleCart(true);
            setCheckoutError(
              'محصول، موجودی یا آدرس ذخیره‌شده دیگر در دسترس نیست. سبد و آدرس را بررسی و اصلاح کنید.',
            );
            return;
          }
          if (orderResponse.status >= 500) setUncertainCheckout('order');
          setCheckoutError(orderError.message);
          return;
        }
        const order = (await orderResponse.json()) as CustomerOrderDetail;
        if (
          !Number.isSafeInteger(order.grandTotalToman) ||
          order.grandTotalToman < 0 ||
          !Number.isSafeInteger(order.shippingTotalToman) ||
          order.shippingTotalToman < 0
        ) {
          setCheckoutError('مبلغ نهایی معتبری از سرویس سفارش دریافت نشد. دوباره تلاش کنید.');
          return;
        }
        orderId = order.id;
        orderNumber = order.orderNumber;
        amountDueToman = order.grandTotalToman;
        void trackFunnelEvent(submittedOrderEvent(order));
        setPendingOrderId(order.id);
        if (useWalletCredit) wallet.refresh();
        setPendingOrderTotalToman(order.grandTotalToman);
        setPendingOrderShippingToman(order.shippingTotalToman);
        setPendingReferralDiscountToman(order.referralDiscountToman ?? 0);
        setPendingWalletAppliedToman(order.walletAppliedToman ?? 0);
        setCompletedOrderNumber(order.orderNumber);
        if (
          (!selectedShippingOption && !shippingPricing) ||
          order.shippingTotalToman !==
            (agreedQuote?.shippingTotalToman ?? estimatedShippingToman) ||
          order.grandTotalToman !== (agreedQuote?.payableToman ?? estimatedTotalToman)
        ) {
          setPriceChange({
            previousTotalToman: estimatedTotalToman,
            orderTotalToman: order.grandTotalToman,
          });
          return;
        }
      }

      setPriceChange(null);

      if (paymentMethod === 'card_to_card') {
        if (!cardToCardSettings?.enabled || !orderId) {
          setCheckoutError('پرداخت کارت‌به‌کارت در حال حاضر در دسترس نیست.');
          return;
        }

        setCardToCardOrder({
          id: orderId,
          number: orderNumber ?? '',
          amountToman: amountDueToman ?? estimatedTotalToman,
        });
        setCardToCardModalOpen(true);
        return;
      }

      phase = 'payment';
      paymentIdempotencyKey.current ??= crypto.randomUUID();
      const paymentResponse = await fetch('/api/checkout/payment', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          orderId,
          idempotencyKey: paymentIdempotencyKey.current,
          provider: bankGateway?.provider,
        }),
      });
      if (!paymentResponse.ok) {
        if (useWalletCredit) wallet.refresh();
        const paymentError = await readError(paymentResponse);
        if (
          paymentError.code === 'CAMPAIGN_QUOTA_UNAVAILABLE' ||
          paymentError.code === 'WALLET_CREDIT_UNAVAILABLE' ||
          paymentError.code === 'REFERRAL_CHECKOUT_UNAVAILABLE'
        ) {
          setQuotaUnavailable(true);
          setCheckoutError(paymentError.message);
          return;
        }
        if (paymentResponse.status === 401) setAuth({ status: 'anonymous', expired: true });
        if (paymentResponse.status >= 500 || paymentResponse.status === 409)
          setUncertainCheckout('payment');
        setCheckoutError(
          paymentResponse.status >= 500 || paymentResponse.status === 409
            ? 'وضعیت آغاز پرداخت مشخص نیست. پیش از هر اقدام دوباره، سفارش را در حساب کاربری بررسی کنید.'
            : `${paymentError.message} سفارش ${toPersianDigits(orderNumber ?? '')} ثبت شده است.`,
        );
        return;
      }
      const payment = (await paymentResponse.json()) as PaymentInitiationResponse;
      if (payment.alreadyPaid) {
        clearCart();
        setPendingOrderId(null);
        setPendingOrderTotalToman(null);
        setPendingOrderShippingToman(null);
        setPendingReferralDiscountToman(0);
        setCompletedOrderNumber(orderNumber);
        return;
      }
      let gatewayUrl: URL;
      try {
        gatewayUrl = new URL(payment.paymentUrl ?? '');
        const localHttpGateway =
          process.env.NODE_ENV !== 'production' &&
          gatewayUrl.protocol === 'http:' &&
          ['localhost', '127.0.0.1'].includes(gatewayUrl.hostname);
        if (gatewayUrl.protocol !== 'https:' && !localHttpGateway) {
          throw new Error('Invalid gateway protocol');
        }
      } catch {
        setUncertainCheckout('payment');
        setCheckoutError('آدرس درگاه معتبر نیست. پیش از تلاش دوباره وضعیت سفارش را بررسی کنید.');
        return;
      }
      window.location.assign(gatewayUrl.toString());
      clearCart();
      setPendingOrderId(null);
      setPendingOrderTotalToman(null);
      setPendingOrderShippingToman(null);
      setPendingReferralDiscountToman(0);
    } catch {
      if (phase !== 'quote') setUncertainCheckout(phase);
      setCheckoutError(
        phase === 'quote'
          ? 'ارتباط برای دریافت قیمت پیشنهادی برقرار نشد. دوباره تلاش کنید.'
          : phase === 'payment'
            ? 'وضعیت آغاز پرداخت مشخص نیست. پرداخت را تکرار نکنید؛ ابتدا سفارش را در حساب کاربری بررسی کنید.'
            : 'پاسخ ثبت سفارش دریافت نشد. پیش از تلاش دوباره، سفارش‌های خود را در حساب کاربری بررسی کنید.',
      );
    } finally {
      checkoutSubmitLock.current = false;
      setQuoteLoading(false);
      setCheckoutLoading(false);
    }
  }

  if (items.length === 0 && !completedOrderNumber) {
    return (
      <div className="py-10">
        <CartReviewNotice review={review} />
        <EmptyState
          title="سبد خرید شما خالی است"
          description="برای ثبت سفارش ابتدا محصولی به سبد خرید اضافه کنید."
          action={<ButtonLink href="/products">مشاهده محصولات</ButtonLink>}
        />
      </div>
    );
  }
  if (completedOrderNumber && items.length === 0) {
    return (
      <div className="py-10">
        <EmptyState
          title="سفارش ثبت شد"
          description={`شماره سفارش ${toPersianDigits(completedOrderNumber)} ثبت شده است.`}
          action={<ButtonLink href="/products">بازگشت به فروشگاه</ButtonLink>}
        />
      </div>
    );
  }
  if (auth.status === 'checking') {
    return <p className="py-10 text-sm text-[var(--sf-color-muted)]">در حال بررسی حساب کاربری…</p>;
  }
  if (auth.status === 'anonymous') {
    return (
      <div className="py-10">
        <EmptyState
          title={auth.expired ? 'نشست شما منقضی شده است' : 'برای ادامه خرید وارد شوید'}
          description="از بخش حساب کاربری دوباره وارد شوید و سپس به صفحه پرداخت برگردید."
          action={<Button onClick={openAuthModal}>ورود یا ثبت‌نام</Button>}
        />
      </div>
    );
  }
  if (auth.status === 'unavailable' || auth.status === 'forbidden') {
    return (
      <div className="py-10">
        <EmptyState
          title={
            auth.status === 'forbidden' ? 'دسترسی به پرداخت مجاز نیست' : 'اتصال به سرویس برقرار نشد'
          }
          description={
            auth.status === 'forbidden'
              ? 'برای بررسی دسترسی حساب خود با پشتیبانی تماس بگیرید.'
              : 'سبد شما حفظ شده است. بعد از برقراری ارتباط صفحه را دوباره باز کنید.'
          }
          action={<ButtonLink href="/cart">بازگشت به سبد خرید</ButtonLink>}
        />
      </div>
    );
  }

  const addressOptions = [
    ...addresses.map((address) => ({
      value: address.id,
      label: `${address.title} — ${address.city}`,
    })),
    { value: NEW_ADDRESS_VALUE, label: 'افزودن آدرس جدید' },
  ];
  const payableAmount = pendingOrderTotalToman ?? currentQuote?.payableToman ?? estimatedTotalToman;
  const displayedShippingToman =
    pendingOrderShippingToman ?? currentQuote?.shippingTotalToman ?? estimatedShippingToman;
  const shippingIsCollect = selectedShippingOption?.pricingMode === 'COLLECT';
  const referralDiscountToman = pendingOrderId
    ? pendingReferralDiscountToman
    : (currentQuote?.referralDiscountToman ?? 0);
  const campaignDiscountToman = currentQuote
    ? currentQuote.discountTotalToman - (currentQuote.referralDiscountToman ?? 0)
    : 0;
  const ordinaryUnits =
    currentQuote?.offerPlan?.ordinaryItems.filter(({ quotaLimited }) => quotaLimited) ?? [];
  const quotedLines = new Map(currentQuote?.pricingLines?.map((line) => [line.lineId, line]));
  const walletAppliedToman = pendingOrderId
    ? pendingWalletAppliedToman
    : (currentQuote?.walletAppliedToman ?? 0);

  return (
    <form
      ref={formRef}
      noValidate
      className="grid gap-10 pb-40 pt-10 lg:grid-cols-[minmax(0,1fr)_22rem] lg:pb-10"
      onSubmit={submitCheckout}
    >
      <section className="min-w-0">
        <p className="mb-3 text-xs text-[var(--sf-color-muted)]" aria-label="مرحلهٔ ثبت سفارش">
          {step === 'delivery' ? 'مرحلهٔ ۱ از ۲' : 'مرحلهٔ ۲ از ۲'}
        </p>
        {step === 'delivery' ? (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 ref={stepHeading} tabIndex={-1} className="scroll-mt-32 text-xl font-medium">
                  اطلاعات ارسال
                </h2>
                <p className="mt-2 text-sm text-[var(--sf-color-muted)]">
                  ورود با {toPersianDigits(auth.user.phone)}
                </p>
              </div>
              {pendingOrderId ? (
                <p className="text-xs text-[var(--sf-color-muted)]">
                  سفارش {toPersianDigits(completedOrderNumber ?? '')} ثبت شده؛ پرداخت را دوباره تلاش
                  کنید.
                </p>
              ) : null}
            </div>

            <div className="mt-7">
              <FormField id="savedAddress" label="آدرس‌های ذخیره‌شده">
                {(controlProps) => (
                  <Select
                    {...controlProps}
                    value={selectedAddressId}
                    options={addressOptions}
                    disabled={addressesLoading || Boolean(pendingOrderId)}
                    placeholder={addressesLoading ? 'در حال دریافت آدرس‌ها…' : 'انتخاب آدرس'}
                    onValueChange={selectAddress}
                  />
                )}
              </FormField>
              {addressError ? (
                <p role="alert" className="mt-2 text-xs leading-5 text-red-600">
                  {addressError}
                </p>
              ) : null}
            </div>

            {selectedAddress ? (
              <article className="mt-5 rounded-[var(--sf-radius-md)] border border-[var(--sf-color-border)] bg-[var(--sf-color-surface)] p-4">
                <div className="flex items-center justify-between gap-3">
                  <h3 className="font-bold">{selectedAddress.title}</h3>
                  {selectedAddress.isDefault ? (
                    <span className="text-xs text-[var(--sf-color-muted)]">آدرس پیش‌فرض</span>
                  ) : null}
                </div>
                <p className="mt-3 text-sm leading-7">
                  {selectedAddress.province}، {selectedAddress.city}،{' '}
                  {toPersianDigits(selectedAddress.addressLine)}
                </p>
                <dl className="mt-3 grid gap-2 text-xs text-[var(--sf-color-muted)] sm:grid-cols-3">
                  <div>
                    <dt className="inline">گیرنده: </dt>
                    <dd className="inline text-[var(--sf-color-ink)]">
                      {selectedAddress.recipientName}
                    </dd>
                  </div>
                  <div>
                    <dt className="inline">تلفن: </dt>
                    <dd dir="ltr" className="inline text-[var(--sf-color-ink)]">
                      {toPersianDigits(selectedAddress.phone)}
                    </dd>
                  </div>
                  <div>
                    <dt className="inline">کد پستی: </dt>
                    <dd className="inline text-[var(--sf-color-ink)]">
                      {toPersianDigits(selectedAddress.postalCode)}
                    </dd>
                  </div>
                </dl>
              </article>
            ) : (
              <div className="mt-7 grid gap-5 sm:grid-cols-2">
                {identity ? (
                  <AddressRecipientFields
                    prefix="checkout-recipient"
                    draft={recipient}
                    profile={identity}
                    onChange={setRecipient}
                    errors={validateDelivery ? recipientErrors : undefined}
                  />
                ) : identityError ? (
                  <div role="alert" className="sm:col-span-2">
                    اطلاعات صاحب حساب دریافت نشد.
                    <Button
                      type="button"
                      variant="text"
                      onClick={() => {
                        setIdentityError(false);
                        setIdentityAttempt((value) => value + 1);
                      }}
                    >
                      تلاش دوباره
                    </Button>
                  </div>
                ) : (
                  <p role="status" className="sm:col-span-2">
                    در حال دریافت اطلاعات صاحب حساب…
                  </p>
                )}
                <FormField
                  id="province"
                  label="استان"
                  error={validateDelivery && addressErrors.province}
                  required
                >
                  {(props) => (
                    <Select
                      {...props}
                      name="province"
                      value={addressFields.province}
                      options={provinceOptions}
                      placeholder="استان را انتخاب کنید"
                      required
                      onValueChange={(province) => {
                        updateField('province', province);
                        updateField('city', '');
                      }}
                    />
                  )}
                </FormField>
                <FormField
                  id="city"
                  label="شهر"
                  error={validateDelivery && addressFields.province && addressErrors.city}
                  required
                >
                  {(props) => (
                    <Select
                      {...props}
                      name="city"
                      value={addressFields.city}
                      options={cityOptions}
                      placeholder={
                        addressFields.province ? 'شهر را انتخاب کنید' : 'ابتدا استان را انتخاب کنید'
                      }
                      disabled={!addressFields.province}
                      required
                      onValueChange={(city) => updateField('city', city)}
                    />
                  )}
                </FormField>
                <FormField
                  id="postalCode"
                  label="کد پستی ۱۰ رقمی"
                  error={validateDelivery && addressErrors.postalCode}
                  required
                  className="sm:col-span-2"
                >
                  {(props) => (
                    <Input
                      {...props}
                      dir="rtl"
                      inputMode="numeric"
                      autoComplete="postal-code"
                      value={addressFields.postalCode}
                      placeholder="۱۲۳۴۵۶۷۸۹۰"
                      maxLength={10}
                      pattern="[۰-۹0-9]{10}"
                      required
                      onChange={(event) =>
                        updateField(
                          'postalCode',
                          toPersianDigits(digitsOnly(event.target.value, 10)),
                        )
                      }
                    />
                  )}
                </FormField>
                <FormField
                  id="addressLine"
                  label="نشانی کامل"
                  error={validateDelivery && addressErrors.addressLine}
                  required
                  className="sm:col-span-2"
                >
                  {(props) => (
                    <Textarea
                      {...props}
                      value={addressFields.addressLine}
                      placeholder="خیابان، کوچه، پلاک، واحد و جزئیات لازم برای تحویل"
                      autoComplete="street-address"
                      required
                      onChange={(event) =>
                        updateField('addressLine', toPersianDigits(event.target.value))
                      }
                    />
                  )}
                </FormField>
                <div className="sm:col-span-2">
                  <label className="inline-flex cursor-pointer items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={saveAddress}
                      onChange={(event) => setSaveAddress(event.target.checked)}
                      className="size-4 accent-[var(--sf-color-ink)]"
                    />
                    این آدرس در حساب کاربری من ذخیره شود
                  </label>
                </div>
                {saveAddress ? (
                  <FormField
                    id="addressTitle"
                    label="عنوان آدرس"
                    hint="برای نمونه: خانه، محل کار یا منزل والدین"
                    error={validateDelivery && addressErrors.addressTitle}
                    required
                    className="sm:col-span-2"
                  >
                    {(props) => (
                      <Input
                        {...props}
                        value={addressFields.title}
                        placeholder="مثلاً خانه"
                        maxLength={100}
                        required
                        onChange={(event) =>
                          updateField('title', toPersianDigits(event.target.value))
                        }
                      />
                    )}
                  </FormField>
                ) : null}
              </div>
            )}

            <fieldset className="mt-10">
              <legend className="text-xl font-medium">روش ارسال</legend>
              {shippingOptions.length ? (
                availableShippingOptions.length ? (
                  <div className="mt-5 grid gap-3 sm:grid-cols-2">
                    {availableShippingOptions.map((option) => {
                      const cost = calculateShippingOptionCost(option, subtotalToman);
                      return (
                        <label
                          key={option.id}
                          aria-disabled={pendingOrderId ? 'true' : undefined}
                          className={`rounded-[var(--sf-radius-md)] border p-4 transition sm:p-5 ${
                            pendingOrderId ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'
                          } ${
                            selectedShippingOption?.id === option.id
                              ? 'border-[var(--sf-color-ink)] bg-[var(--sf-color-surface)]'
                              : 'border-[var(--sf-color-border)]'
                          }`}
                        >
                          <span className="flex items-start gap-3">
                            <input
                              type="radio"
                              name="shippingCarrier"
                              value={option.id}
                              disabled={Boolean(pendingOrderId)}
                              checked={selectedShippingOption?.id === option.id}
                              onChange={() => setShippingCarrierId(option.id)}
                              className="mt-1.5 size-4 shrink-0 accent-[var(--sf-color-ink)]"
                            />
                            {option.logo?.url ? (
                              // eslint-disable-next-line @next/next/no-img-element -- Carrier logos use admin-managed public media URLs.
                              <img
                                src={option.logo.url}
                                alt=""
                                className="size-11 shrink-0 rounded-full border border-[var(--sf-color-border)] bg-white object-contain p-1.5"
                              />
                            ) : null}
                            <span className="min-w-0 flex-1">
                              <strong className="block text-sm sm:text-base">{option.name}</strong>
                              <span className="mt-1.5 flex flex-wrap items-baseline gap-x-1 text-xs">
                                <span className="text-[var(--sf-color-muted)]">هزینه ارسال:</span>
                                <span className="font-medium text-[var(--sf-color-ink)]">
                                  {option.pricingMode === 'COLLECT'
                                    ? 'پرداخت هنگام تحویل'
                                    : formatShippingToman(cost)}
                                </span>
                              </span>
                              {option.subtitle ? (
                                <span className="mt-2 block text-xs leading-6 text-[var(--sf-color-muted)]">
                                  {option.subtitle}
                                </span>
                              ) : null}
                            </span>
                          </span>
                        </label>
                      );
                    })}
                  </div>
                ) : (
                  <p role="alert" className="mt-4 text-sm text-red-600">
                    برای این مقصد روش ارسال فعالی وجود ندارد.
                  </p>
                )
              ) : shippingPricing ? null : (
                <p role="alert" className="mt-4 text-sm text-red-600">
                  در حال حاضر روش ارسال فعالی ثبت نشده است.
                </p>
              )}
            </fieldset>

            <div className="mt-10">
              <FormField
                id="customerNote"
                label="توضیحات سفارش یا تحویل"
                hint="اگر برای آماده‌سازی سفارش یا زمان و شیوه تحویل نکته‌ای دارید، اینجا بنویسید."
              >
                {(props) => (
                  <Textarea
                    {...props}
                    value={customerNote}
                    placeholder="مثلاً لطفاً پیش از تحویل تماس بگیرید."
                    maxLength={CUSTOMER_NOTE_MAX_LENGTH}
                    disabled={Boolean(pendingOrderId)}
                    onChange={(event) => setCustomerNote(event.target.value)}
                  />
                )}
              </FormField>
              <p className="mt-2 text-end text-xs text-[var(--sf-color-subtle)]">
                {PERSIAN_INTEGER_FORMATTER.format(customerNote.length)} از{' '}
                {PERSIAN_INTEGER_FORMATTER.format(CUSTOMER_NOTE_MAX_LENGTH)} کاراکتر
              </p>
            </div>
          </>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 ref={stepHeading} tabIndex={-1} className="scroll-mt-32 text-xl font-medium">
                پرداخت
              </h2>
              {!pendingOrderId && !uncertainCheckout && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => changeStep('delivery')}
                  disabled={checkoutLoading}
                >
                  بازگشت به اطلاعات ارسال
                </Button>
              )}
            </div>
            <fieldset className="mt-10">
              <legend className="text-xl font-medium">روش پرداخت</legend>
              <div className="mt-5 grid gap-3 sm:grid-cols-2">
                <label
                  aria-disabled={bankGateway ? undefined : 'true'}
                  className={`rounded-[var(--sf-radius-md)] border p-4 transition ${
                    bankGateway ? 'cursor-pointer' : 'cursor-not-allowed opacity-55'
                  } ${
                    paymentMethod === 'gateway'
                      ? 'border-[var(--sf-color-ink)] bg-[var(--sf-color-surface)]'
                      : 'border-[var(--sf-color-border)]'
                  }`}
                >
                  <span className="flex items-center gap-3">
                    <input
                      type="radio"
                      name="paymentMethod"
                      value="gateway"
                      disabled={!bankGateway}
                      checked={paymentMethod === 'gateway'}
                      onChange={() => setPaymentMethod('gateway')}
                      className="size-4 accent-[var(--sf-color-ink)]"
                    />
                    <strong className="text-sm">پرداخت از طریق درگاه بانکی</strong>
                  </span>
                  <span className="mt-2 block ps-7 text-xs leading-6 text-[var(--sf-color-muted)]">
                    {bankGateway
                      ? `پرداخت امن و آنلاین از طریق ${bankGateway.displayName}`
                      : 'درگاه بانکی در حال حاضر در دسترس نیست.'}
                  </span>
                </label>

                <label
                  className={`rounded-[var(--sf-radius-md)] border p-4 transition ${
                    cardToCardSettings?.enabled ? 'cursor-pointer' : 'cursor-not-allowed opacity-55'
                  } ${
                    paymentMethod === 'card_to_card'
                      ? 'border-[var(--sf-color-ink)] bg-[var(--sf-color-surface)]'
                      : 'border-[var(--sf-color-border)]'
                  }`}
                >
                  <span className="flex items-center gap-3">
                    <input
                      type="radio"
                      name="paymentMethod"
                      value="card_to_card"
                      disabled={!cardToCardSettings?.enabled}
                      checked={paymentMethod === 'card_to_card'}
                      onChange={() => setPaymentMethod('card_to_card')}
                      className="size-4 accent-[var(--sf-color-ink)]"
                    />
                    <strong className="text-sm">پرداخت کارت‌به‌کارت</strong>
                  </span>
                  <span className="mt-2 block ps-7 text-xs leading-6 text-[var(--sf-color-muted)]">
                    در این روش هزینه مالیات و کارمزد پرداخت از طریق درگاه بانکی وجود ندارد.
                  </span>
                </label>
              </div>
            </fieldset>
            {promotionsAvailable && !pendingOrderId && (
              <FormField id="checkout-coupon" label="کد تخفیف">
                {(control) => (
                  <Input
                    {...control}
                    dir="ltr"
                    maxLength={32}
                    autoComplete="off"
                    value={couponCode}
                    onChange={(event) => {
                      setCouponCode(event.currentTarget.value);
                      setQuote(null);
                    }}
                  />
                )}
              </FormField>
            )}
            {!pendingOrderId &&
              (quotedLines.size > 0 || Boolean(currentQuote?.offerPlan?.offers.length)) && (
                <section
                  aria-label="جزئیات مبلغ کالاها"
                  className="mt-5 space-y-3 border border-[var(--sf-color-border)] p-4"
                >
                  <h2 className="font-medium">جزئیات مبلغ کالاها</h2>
                  <ul className="divide-y divide-[var(--sf-color-border)]">
                    {items.map((item) => {
                      const line = quotedLines.get(`${item.variantId}/${item.platingType ?? ''}`);
                      return (
                        line && (
                          <li key={item.key} className="space-y-2 py-3">
                            <p className="text-sm font-medium">
                              {item.productName} · {item.variantLabel}
                            </p>
                            <CartLinePricing line={line} />
                          </li>
                        )
                      );
                    })}
                  </ul>
                  {currentQuote?.offerPlan?.offers.map((offer) => (
                    <p className="text-sm" key={offer.campaignId}>
                      {offer.name} ·{' '}
                      {formatTomanPrice(
                        offer.merchandiseDiscountToman + offer.shippingDiscountToman,
                      )}
                    </p>
                  ))}
                </section>
              )}
            {!pendingOrderId && currentQuote && ordinaryUnits.length > 0 && (
              <section
                className="mt-5 space-y-3 border border-[var(--sf-color-border)] p-4"
                aria-label="خرید مازاد سهمیه"
              >
                <h2 className="font-medium">واحدهای مازاد سهمیه</h2>
                <ul className="space-y-2 text-sm">
                  {ordinaryUnits.map(({ lineId, variantId, quantity, unitRegularToman }) => {
                    const item =
                      items.find(
                        (entry) => `${entry.variantId}/${entry.platingType ?? ''}` === lineId,
                      ) ?? items.find((entry) => entry.variantId === variantId);
                    return (
                      <li
                        key={lineId}
                        className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1"
                      >
                        <span>
                          {item
                            ? `${item.productName} · ${item.variantLabel}`
                            : 'کالای مازاد سهمیه'}
                        </span>
                        <span>
                          {new Intl.NumberFormat('fa-IR').format(quantity)} واحد، هر واحد{' '}
                          {formatTomanPrice(unitRegularToman)}
                        </span>
                      </li>
                    );
                  })}
                </ul>
                <label className="flex items-start gap-2 text-sm leading-6">
                  <input
                    type="checkbox"
                    className="mt-1 shrink-0"
                    checked={ordinaryConsentToken === currentQuote.quoteToken}
                    onChange={(event) =>
                      setOrdinaryConsentToken(
                        event.currentTarget.checked ? currentQuote.quoteToken : null,
                      )
                    }
                  />
                  خرید واحدهای مازاد سهمیه را با قیمت عادیِ نمایش‌داده‌شده تأیید می‌کنم.
                </label>
              </section>
            )}
          </>
        )}
      </section>

      <aside className="min-w-0 space-y-3 lg:sticky lg:top-24 lg:h-fit lg:border lg:border-[var(--sf-color-border)] lg:p-5">
        <h2 className="text-lg font-medium">
          {step === 'payment' ? 'خلاصه پرداخت' : 'برآورد سفارش'}
        </h2>
        {!pricingPending && (
          <div className="mt-4 grid gap-2 border-b border-[var(--sf-color-border)] pb-3 text-xs lg:mt-5 lg:text-sm">
            <div className="flex items-center justify-between gap-4">
              <span className="text-[var(--sf-color-muted)]">
                جمع سبد ({new Intl.NumberFormat('fa-IR').format(itemCount)} کالا)
              </span>
              <span>
                {formatTomanPrice(
                  currentQuote
                    ? currentQuote.merchandiseTotalToman + currentQuote.platingTotalToman
                    : subtotalToman,
                )}
              </span>
            </div>
            {currentQuote && campaignDiscountToman > 0 && (
              <div className="flex items-center justify-between gap-4">
                <span>
                  {currentQuote.offerPlan?.offers.length
                    ? 'تخفیف کمپین روی کالاها'
                    : `تخفیف ${currentQuote.campaignName}`}
                </span>
                <span>{formatTomanPrice(campaignDiscountToman)}</span>
              </div>
            )}
            {currentQuote?.couponStatus === 'BETTER_OFFER' && (
              <p role="status">پیشنهاد دیگری مبلغ کمتری داشت و کد تخفیف اعمال نشد.</p>
            )}
            {currentQuote?.couponStatus === 'APPLIED' && <p role="status">کد تخفیف اعمال شد.</p>}
            {currentQuote?.couponStatus === 'UNAVAILABLE' && (
              <p role="status">کد تخفیف برای این سبد قابل استفاده نیست. مبلغ فعلی را بررسی کنید.</p>
            )}
            {referralDiscountToman > 0 && (
              <div className="flex items-center justify-between gap-4" role="status">
                <span>هدیهٔ معرفی خرید اول</span>
                <span>{formatTomanPrice(referralDiscountToman)}</span>
              </div>
            )}
            {walletAppliedToman > 0 && (
              <div className="flex items-center justify-between gap-4" role="status">
                <span>اعتبار مصرف‌شده از کیف پول</span>
                <span>{formatTomanPrice(walletAppliedToman)}</span>
              </div>
            )}
            <div className="flex items-center justify-between gap-4">
              <span className="text-[var(--sf-color-muted)]">
                {currentQuote && currentQuote.shippingDiscountToman > 0
                  ? 'ارسال با تخفیف کمپین'
                  : 'هزینه ارسال'}
              </span>
              <span>
                {shippingIsCollect
                  ? 'پس‌کرایه'
                  : displayedShippingToman === null
                    ? 'هنگام ثبت سفارش'
                    : formatShippingToman(displayedShippingToman)}
              </span>
            </div>
          </div>
        )}
        {step === 'payment' && (
          <>
            {referralAvailable && !pendingOrderId && (
              <>
                <label className="flex items-start gap-2 text-sm">
                  <input
                    type="checkbox"
                    className="mt-1 size-4 shrink-0 accent-[var(--sf-color-ink)]"
                    checked={useReferralCredit}
                    disabled={checkoutLoading}
                    onChange={(event) => {
                      setUseReferralCredit(event.currentTarget.checked);
                      setQuote(null);
                    }}
                  />
                  استفاده از هدیهٔ معرفی خرید اول
                </label>
                {useReferralCredit && (
                  <p className="text-sm">
                    {currentQuote && !referralDiscountToman
                      ? 'شرایط اعمال هدیهٔ معرفی برای این سفارش برقرار نیست.'
                      : 'مبلغ هدیهٔ معرفی خرید اول در پیش‌نمایش پرداخت مشخص می‌شود.'}
                  </p>
                )}
              </>
            )}
            {wallet.state.status !== 'ready' || availableWalletToman > 0 || useWalletCredit ? (
              <section className="space-y-3" aria-labelledby="checkout-wallet-heading">
                <h2 id="checkout-wallet-heading" className="pb-2 text-xl font-medium">
                  اعتبار کیف پول
                </h2>
                {wallet.state.status === 'ready' && (
                  <dl className="grid gap-2 text-sm sm:max-w-xl">
                    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
                      <dt>اعتبار قابل استفادهٔ کیف پول</dt>
                      <dd className="font-semibold">{formatTomanPrice(availableWalletToman)}</dd>
                    </div>
                    {!pendingOrderId && (
                      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
                        <dt>
                          {canQuoteWallet
                            ? 'حداکثر اعتبار این سفارش'
                            : 'برآورد حداکثر اعتبار این سفارش'}
                        </dt>
                        <dd className="font-semibold" aria-live="polite">
                          {walletMaximumToman !== undefined || availableWalletToman === 0
                            ? formatTomanPrice(walletMaximumToman ?? 0)
                            : walletPreview.preview === null
                              ? 'در دسترس نیست'
                              : 'در حال محاسبه…'}
                        </dd>
                      </div>
                    )}
                  </dl>
                )}
                {wallet.state.status === 'loading' && (
                  <p role="status" className="text-sm">
                    در حال دریافت ماندهٔ کیف پول…
                  </p>
                )}
                {wallet.state.status === 'error' && (
                  <p role="status" className="text-sm">
                    دریافت ماندهٔ کیف پول انجام نشد.{' '}
                    <Button type="button" variant="text" onClick={wallet.refresh}>
                      تلاش دوباره
                    </Button>
                  </p>
                )}
                {canPreviewWallet && walletPreview.preview === null && (
                  <p role="status" className="text-sm">
                    دریافت سقف اعتبار انجام نشد.{' '}
                    <Button type="button" variant="text" onClick={walletPreview.refresh}>
                      محاسبهٔ دوبارهٔ سقف
                    </Button>
                  </p>
                )}
                {!pendingOrderId && (availableWalletToman > 0 || useWalletCredit) && (
                  <div className="max-w-xl space-y-3">
                    <label className="flex items-center gap-2 text-sm font-medium">
                      <input
                        type="checkbox"
                        role="switch"
                        className="peer sr-only"
                        checked={useWalletCredit}
                        disabled={
                          checkoutLoading ||
                          (!useWalletCredit && canQuoteWallet && walletMaximumToman === 0)
                        }
                        onChange={(event) =>
                          selectWalletMode(event.currentTarget.checked ? 'maximum' : 'off')
                        }
                      />
                      <span
                        aria-hidden="true"
                        className="relative h-5 w-9 shrink-0 rounded-full border border-[var(--sf-color-muted)] bg-[var(--sf-color-surface)] after:absolute after:start-0.5 after:top-0.5 after:size-3.5 after:rounded-full after:bg-[var(--sf-color-muted)] peer-checked:border-[var(--sf-color-ink)] peer-checked:bg-[var(--sf-color-ink)] peer-checked:after:start-[1.125rem] peer-checked:after:bg-[var(--sf-color-inverse)] peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-disabled:opacity-50"
                      />
                      {walletMode === 'custom'
                        ? 'استفاده از اعتبار کیف پول'
                        : 'استفاده از حداکثر اعتبار کیف پول'}
                    </label>
                    {useWalletCredit && (
                      <label className="flex items-center gap-2 ps-6 text-sm">
                        <input
                          type="checkbox"
                          className="size-4 shrink-0 accent-[var(--sf-color-ink)]"
                          checked={walletMode === 'custom'}
                          disabled={checkoutLoading}
                          onChange={(event) =>
                            selectWalletMode(event.currentTarget.checked ? 'custom' : 'maximum')
                          }
                        />
                        می‌خواهم مبلغ کمتری مصرف کنم
                      </label>
                    )}
                    {walletMode === 'custom' && (
                      <FormField
                        id="checkout-wallet-amount"
                        label="مبلغ دلخواه مصرف اعتبار (تومان)"
                        hint={
                          requestedWalletToman === undefined
                            ? undefined
                            : `${persianIntegerToWords(requestedWalletToman)} تومان`
                        }
                        error={
                          walletAmountError && (
                            <span className="text-red-600">{walletAmountError}</span>
                          )
                        }
                      >
                        {(control) => (
                          <Input
                            {...control}
                            inputMode="numeric"
                            dir="ltr"
                            autoComplete="off"
                            value={
                              requestedWalletToman === undefined
                                ? ''
                                : PERSIAN_INTEGER_FORMATTER.format(requestedWalletToman)
                            }
                            disabled={checkoutLoading}
                            onChange={(event) => {
                              const amount = toAsciiDigits(event.currentTarget.value).replace(
                                /[,٬\s]/g,
                                '',
                              );
                              if (!/^\d{0,10}$/.test(amount)) return;
                              setWalletAmount(amount);
                              setQuote(null);
                              setCheckoutError(null);
                            }}
                          />
                        )}
                      </FormField>
                    )}
                    {useWalletCredit && !canQuoteWallet && (
                      <p className="text-xs">سقف قطعی پس از تکمیل اطلاعات ارسال محاسبه می‌شود.</p>
                    )}
                    {canQuoteWallet && walletMaximumToman === 0 && (
                      <p role="status" className="text-sm">
                        {walletReason(walletPreview.preview?.reason)}
                      </p>
                    )}
                    {redemptionBaseToman !== undefined &&
                      walletMaximumToman !== undefined &&
                      walletMaximumToman > 0 &&
                      walletMaximumToman < availableWalletToman && (
                        <p className="text-xs leading-6 text-[var(--sf-color-muted)]">
                          جمع قیمت کالاهای قابل خرید با اعتبار، پس از تخفیف{' '}
                          {formatTomanPrice(redemptionBaseToman)} است. سقف مصرف اعتبار از همین مبلغ
                          محاسبه می‌شود.
                        </p>
                      )}
                  </div>
                )}
              </section>
            ) : null}
            {!pendingOrderId && (
              <CheckoutClubNotices
                rewardRequest={
                  wallet.state.status === 'ready' &&
                  availableWalletToman === 0 &&
                  !pricingPending &&
                  !review.error &&
                  !review.unavailable &&
                  (selectedShippingOption || shippingPricing)
                    ? JSON.stringify(orderDraft(selectedAddress?.id, 'off', false))
                    : null
                }
              />
            )}
          </>
        )}
        {!pricingPending && priceChange ? (
          <div className="mb-3 lg:mb-0">
            <div className="hidden items-center justify-between gap-4 text-sm text-[var(--sf-color-muted)] lg:mt-3 lg:flex">
              <span>مبلغ قبلی سبد</span>
              <span className="line-through">
                {formatTomanPrice(priceChange.previousTotalToman)}
              </span>
            </div>
            <p
              role="alert"
              className="border border-[var(--sf-color-border)] bg-[var(--sf-color-surface)] p-2 text-xs leading-5 lg:mt-4 lg:p-3 lg:leading-6"
            >
              مبلغ سفارش تغییر کرده است؛ مبلغ جدید را بررسی و تأیید کنید.
            </p>
          </div>
        ) : null}
        <GatewayVpnWarning
          visible={step === 'payment' && paymentMethod === 'gateway' && Boolean(bankGateway)}
        />
        <CartReviewNotice review={review} />
        {checkoutError ? (
          <p role="alert" className="mt-3 text-xs leading-5 text-red-600 lg:mt-5 lg:leading-6">
            {checkoutError}
          </p>
        ) : null}
        <div className="hidden lg:block">
          <ButtonLink href="/cart" variant="text" className="mt-3 w-full">
            بازگشت به سبد خرید
          </ButtonLink>
        </div>
        <div className="fixed inset-x-0 bottom-0 z-40 border-t border-[var(--sf-color-border)] bg-[var(--sf-color-canvas)] px-3 pb-[env(safe-area-inset-bottom)] shadow-[0_-8px_24px_rgb(17_17_17/0.1)] lg:static lg:border-0 lg:p-0 lg:shadow-none">
          <div className="flex min-h-[4.25rem] flex-wrap items-center justify-between gap-x-2 gap-y-1 py-2 lg:block lg:py-0">
            {pricingPending ? (
              <CartCalculatingNotice />
            ) : (
              <div className="min-w-0 lg:flex lg:items-center lg:justify-between lg:gap-4">
                <span className="block text-xs text-[var(--sf-color-muted)] lg:text-sm">
                  {step === 'delivery' ? 'برآورد مبلغ' : 'مبلغ قابل پرداخت'}
                </span>
                <strong className="block whitespace-nowrap text-sm font-bold sm:text-lg lg:text-2xl">
                  {formatTomanPrice(priceChange?.orderTotalToman ?? payableAmount)}
                </strong>
              </div>
            )}
            {!pricingPending &&
            (uncertainCheckout || staleCart || quotaUnavailable || review.unavailable) ? (
              <ButtonLink
                href={
                  staleCart || review.unavailable
                    ? '/cart'
                    : pendingOrderId
                      ? `/account/orders/${pendingOrderId}`
                      : '/account/orders'
                }
                className="whitespace-nowrap px-3 text-center text-xs sm:px-5 sm:text-sm lg:mt-5 lg:w-full"
              >
                {staleCart || review.unavailable ? 'بازبینی و اصلاح سبد خرید' : 'بررسی وضعیت سفارش'}
              </ButtonLink>
            ) : (
              <Button
                type="submit"
                loading={checkoutLoading}
                disabled={
                  pricingPending ||
                  review.error ||
                  (step === 'delivery' && (addressesLoading || (!selectedAddress && !identity)))
                }
                className="whitespace-nowrap px-3 text-center text-xs sm:px-5 sm:text-sm lg:mt-5 lg:w-full"
              >
                {step === 'delivery' ? (
                  'ادامه و پرداخت'
                ) : priceChange ? (
                  'تأیید مبلغ جدید و پرداخت'
                ) : (promotionsAvailable ||
                    useWalletCredit ||
                    referralAvailable ||
                    recoveredCart) &&
                  !pendingOrderId &&
                  !currentQuote ? (
                  'بررسی مبلغ نهایی'
                ) : paymentMethod === 'card_to_card' ? (
                  pendingOrderId ? (
                    'ادامه پرداخت کارت‌به‌کارت'
                  ) : (
                    <>
                      <span aria-hidden="true" className="sm:hidden">
                        پرداخت کارت‌به‌کارت
                      </span>
                      <span className="sr-only sm:not-sr-only">
                        ثبت سفارش و پرداخت کارت‌به‌کارت
                      </span>
                    </>
                  )
                ) : pendingOrderId ? (
                  'تلاش مجدد برای پرداخت'
                ) : (
                  'ثبت سفارش و پرداخت'
                )}
              </Button>
            )}
          </div>
        </div>
        {step === 'payment' && (
          <p className="pt-1 text-[0.6875rem] leading-5 text-[var(--sf-color-muted)]">
            با ثبت سفارش،{' '}
            <a
              className="underline underline-offset-2"
              href="/terms"
              target="_blank"
              rel="noopener noreferrer"
            >
              شرایط خرید
            </a>{' '}
            را می‌پذیرم.
          </p>
        )}
      </aside>

      {cardToCardOrder && cardToCardSettings && cardToCardModalOpen ? (
        <CardToCardPaymentModal
          key={cardToCardOrder.id}
          open
          orderId={cardToCardOrder.id}
          orderNumber={cardToCardOrder.number}
          amountToman={cardToCardOrder.amountToman}
          settings={cardToCardSettings}
          onClose={() => setCardToCardModalOpen(false)}
          onSubmitted={() => {
            clearCart();
            router.push(
              `/payment/result?orderId=${encodeURIComponent(cardToCardOrder.id)}&receipt=1`,
            );
          }}
        />
      ) : null}
    </form>
  );
}
