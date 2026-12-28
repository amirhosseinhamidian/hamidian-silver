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
    public readonly fields: Record<string, string> = {},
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
      typeof result?.error?.details?.fields === 'object' && result.error.details.fields !== null
        ? Object.fromEntries(
            Object.entries(result.error.details.fields).filter(
              (entry): entry is [string, string] => typeof entry[1] === 'string',
            ),
          )
        : {},
    );
  }
  return result as T;
}

const maxToman = 2_147_483_647;

export function socialOrderWholeToman(value: string) {
  const digits = exactPaymentAmount(value);
  return digits === null || Number(digits) > maxToman ? 0 : Number(digits);
}

export function socialOrderLineInput(
  line: SocialOrderLine,
  index = 0,
): SocialOrderInput['items'][number] {
  const quantity = socialOrderWholeToman(line.quantity);
  const unitSalePriceToman = socialOrderWholeToman(line.unitPrice);
  const unitWeightGrams = toAsciiDigits(line.weight.trim()).replace(/[٫،,]/g, '.');
  const fields: Record<string, string> = {};
  const field = `order.items.${index}`;
  if (!quantity || quantity > 99) fields[`${field}.quantity`] = 'تعداد باید بین ۱ و ۹۹ باشد.';
  if (!unitSalePriceToman)
    fields[`${field}.unitSalePriceToman`] = 'مبلغ نهایی واحد را به تومان وارد کنید.';
  if (
    (line.source === 'MANUAL' || unitWeightGrams) &&
    (!/^(?:0|[1-9]\d{0,6})(?:\.\d{1,3})?$/.test(unitWeightGrams) || Number(unitWeightGrams) <= 0)
  ) {
    fields[`${field}.unitWeightGrams`] = 'وزن واحد باید مثبت و حداکثر سه رقم اعشار داشته باشد.';
  }
  if (line.source === 'CATALOG' && !line.catalog)
    fields[`${field}.variantId`] = 'تنوع محصول را از کاتالوگ انتخاب کنید.';
  if (line.source === 'MANUAL') {
    if (!line.name.trim()) fields[`${field}.name`] = 'نام قلم دستی را وارد کنید.';
    if (!line.supplierId) fields[`${field}.supplierId`] = 'تأمین‌کننده را انتخاب کنید.';
  }
  if (Object.keys(fields).length)
    throw new SocialIntakeError(400, 'اطلاعات قلم سفارش را بررسی کنید.', fields);
  const terms = {
    quantity,
    unitSalePriceToman,
    supplierId: line.supplierId || undefined,
    platingType: line.platingType || undefined,
    unitWeightGrams: unitWeightGrams || undefined,
  };
  if (line.source === 'CATALOG') {
    return { ...terms, source: 'CATALOG', variantId: line.catalog?.id };
  }
  return {
    ...terms,
    source: 'MANUAL',
    name: line.name.trim(),
    sizeLabel: line.size.trim() || undefined,
    imageMediaId: line.imageMediaId,
  };
}
