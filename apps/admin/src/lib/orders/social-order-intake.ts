import { exactPaymentAmount } from '@/lib/payments/payment-accounting-client';
import { toAsciiDigits } from '@/lib/presentation/formatters';
import type { components } from '@hamidian/contracts';

export type SocialOrderInput = components['schemas']['CreateSocialOrderDto'];
export type PlatingType = NonNullable<SocialOrderInput['items'][number]['platingType']>;
export type SalesChannel = SocialOrderInput['channel'];

export const socialChannels = [
  { value: 'INSTAGRAM', label: 'اینستاگرام' },
  { value: 'TELEGRAM', label: 'تلگرام' },
  { value: 'WHATSAPP', label: 'واتساپ' },
  { value: 'BALE', label: 'بله' },
] as const;

export const platingTypes = [
  { value: 'GOLD', label: 'طلا' },
  { value: 'ROSE_GOLD', label: 'رزگلد' },
  { value: 'RHODIUM', label: 'رودیوم' },
] as const;

export type IntakeSupplier = { id: string; name: string; preparationDays: number | null };
export type SocialOrderOptions = {
  suppliers: IntakeSupplier[];
  carriers: { id: string; name: string }[];
};

export type CatalogVariant = {
  id: string;
  name: string | null;
  sku: string;
  productName: string;
  unitSalePriceToman: number;
  weightGrams: string | null;
  sizeLabel: string | null;
  supplierId: string | null;
  supplierPreparationDays: number | null;
  platingTypes: PlatingType[];
};

export type SocialOrderLine = {
  id: string;
  source: 'CATALOG' | 'MANUAL';
  catalog: CatalogVariant | null;
  name: string;
  weight: string;
  size: string;
  imageMediaId?: string;
  supplierId: string;
  quantity: string;
  unitPrice: string;
  platingType: PlatingType | '';
};

export const emptySocialLine = (id: string): SocialOrderLine => ({
  id,
  source: 'CATALOG',
  catalog: null,
  name: '',
  weight: '',
  size: '',
  supplierId: '',
  quantity: '1',
  unitPrice: '',
  platingType: '',
});

export class SocialIntakeError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export async function requestSocialIntake<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`/api/orders/social/${path}`, { ...init, cache: 'no-store' });
  const result = await response.json().catch(() => null);
  if (!response.ok) {
    const message = result?.error?.message ?? result?.message;
    throw new SocialIntakeError(
      response.status,
      typeof message === 'string' && /[آ-ی]/.test(message)
        ? message
        : 'عملیات ثبت سفارش انجام نشد. اطلاعات را بررسی کنید و دوباره تلاش کنید.',
    );
  }
  return result as T;
}

const maxToman = 2_147_483_647;

export function socialOrderWholeToman(value: string) {
  const digits = exactPaymentAmount(value);
  return digits === null || Number(digits) > maxToman ? 0 : Number(digits);
}

export function socialOrderLineInput(line: SocialOrderLine): SocialOrderInput['items'][number] {
  const quantity = socialOrderWholeToman(line.quantity);
  const unitSalePriceToman = socialOrderWholeToman(line.unitPrice);
  if (!quantity || quantity > 99 || !unitSalePriceToman) {
    throw new Error('تعداد و مبلغ نهایی هر قلم را بررسی کنید.');
  }
  const terms = {
    quantity,
    unitSalePriceToman,
    supplierId: line.supplierId || undefined,
    platingType: line.platingType || undefined,
  };
  if (line.source === 'CATALOG') {
    if (!line.catalog) throw new Error('تنوع محصول را از کاتالوگ انتخاب کنید.');
    return { ...terms, source: 'CATALOG', variantId: line.catalog.id };
  }
  const unitWeightGrams = toAsciiDigits(line.weight.trim()).replace(/[٫،,]/g, '.');
  if (
    !line.name.trim() ||
    !line.supplierId ||
    !/^(?:0|[1-9]\d{0,6})(?:\.\d{1,3})?$/.test(unitWeightGrams) ||
    Number(unitWeightGrams) <= 0
  ) {
    throw new Error('نام، وزن مثبت و تأمین‌کننده برای قلم دستی الزامی‌اند.');
  }
  return {
    ...terms,
    source: 'MANUAL',
    name: line.name.trim(),
    unitWeightGrams,
    sizeLabel: line.size.trim() || undefined,
    imageMediaId: line.imageMediaId,
  };
}
