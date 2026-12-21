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
