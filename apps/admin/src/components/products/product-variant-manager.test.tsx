import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  CatalogSizeManager,
  ProductVariantManager,
} from '@/components/products/product-variant-manager';
import type { AdminProduct, CatalogSize, CatalogSizeGroup } from '@/lib/catalog/catalog-model';

const router = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router }));

afterEach(() => vi.unstubAllGlobals());

const ringSizeGroup: CatalogSizeGroup = {
  id: 'group-ring',
  code: 'RING',
  name: 'سایز انگشتر',
  selectionLabel: 'انتخاب سایز',
  cartLabel: 'سایز',
  sortOrder: 1,
  active: true,
};

const product: AdminProduct = {
  id: 'product-1',
  name: 'انگشتر نقره',
  slug: 'silver-ring',
  shortDescription: null,
  description: null,
  status: 'DRAFT',
  purchaseMode: 'SIMPLE',
  sizeMode: 'SIZED',
  salePriceToman: null,
  compareAtPriceToman: null,
  seoTitle: null,
  seoDescription: null,
  seoCanonicalPath: null,
  seoNoIndex: false,
  seoOgMediaId: null,
  seoOgMedia: null,
  createdAt: '2026-09-07T10:00:00.000Z',
  updatedAt: '2026-09-07T10:00:00.000Z',
  brand: null,
  country: null,
  categories: [],
  variants: [
    {
      id: 'variant-1',
      sku: 'RING-52',
      name: 'سایز ۵۲',
      weightGrams: 4.25,
      salePriceToman: 4_500_000,
      compareAtPriceToman: null,
      active: true,
      inventoryMode: 'OWN',
      components: [],
      size: { id: 'size-1', label: 'سایز ۵۲', group: ringSizeGroup },
    },
  ],
  media: [],
  attributes: [],
  mediaCount: 0,
  sizeGroup: ringSizeGroup,
};

const sizes: readonly CatalogSize[] = [
  {
    id: 'size-1',
    groupId: ringSizeGroup.id,
    code: '52',
    label: 'سایز ۵۲',
    sortOrder: 1,
    active: true,
    group: ringSizeGroup,
  },
];

function jsonResponse(body: unknown = { success: true }): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('ProductVariantManager', () => {
  it('previews and saves only dirty numeric fields of the selected existing rows', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ updatedVariantIds: ['variant-1'] }));
    vi.stubGlobal('fetch', fetchMock);
    const stamp = '2026-12-12T08:30:00.000Z';
    render(
      <ProductVariantManager
        product={{
          ...product,
          variants: [
            { ...product.variants[0]!, lengthMm: 22, updatedAt: stamp },
            { ...product.variants[0]!, id: 'variant-2', sku: 'RING-54', updatedAt: stamp },
          ],
        }}
        sizes={sizes}
      />,
    );
    const controls = screen.getByText('اعمال گروهی مقادیر تنوع').closest('details')!;
    fireEvent.click(within(controls).getByText('اعمال گروهی مقادیر تنوع'));
    fireEvent.click(within(controls).getByRole('checkbox', { name: /RING-52/ }));
    fireEvent.change(within(controls).getByLabelText('وزن به گرم'), { target: { value: '۵٫۲۵' } });
    fireEvent.click(within(controls).getByRole('button', { name: 'پیش‌نمایش اعمال گروهی' }));
    expect(fetchMock).not.toHaveBeenCalled();
    fireEvent.click(within(controls).getByRole('button', { name: 'اعمال به ردیف‌های منتخب' }));
    const rows = screen.getByRole('region', { name: 'بازبینی ردیف‌های منتخب' });
    fireEvent.change(within(rows).getByLabelText('طول به میلی‌متر'), { target: { value: '۲۴' } });
    fireEvent.click(screen.getByRole('button', { name: 'ذخیرهٔ گروهی تنوع‌ها' }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/catalog/products/product-1/variants',
      expect.objectContaining({
        method: 'PATCH',
        body: JSON.stringify({
          rows: [
            { variantId: 'variant-1', expectedUpdatedAt: stamp, weightGrams: 5.25, lengthMm: 24 },
          ],
        }),
      }),
    );
  });

  it('uses compact mobile cards with an editable details bottom sheet', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse());
    vi.stubGlobal('fetch', fetchMock);
    render(<ProductVariantManager product={product} sizes={sizes} />);

    expect(screen.getByRole('region', { name: 'کارت‌های تنوع محصول' })).toHaveClass('md:hidden');
    fireEvent.click(screen.getAllByRole('button', { name: 'مشاهده جزئیات و عملیات' })[0]);
    const dialog = await screen.findByRole('dialog', { name: /تنوع RING-۵۲/ });
    fireEvent.change(within(dialog).getByLabelText(/وزن به گرم/), {
      target: { value: '۵٫۱۲۵' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'ذخیره تغییرات' }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/catalog/products/product-1/variants/variant-1',
      expect.objectContaining({
        method: 'PATCH',
        body: expect.stringContaining('5.125'),
      }),
    );
    expect(router.refresh).toHaveBeenCalled();
  });

  it('requires initial stock for a new independent variant on a published product and submits explicit zero', async () => {
    const fetchMock = vi.fn((_, options?: RequestInit) =>
      Promise.resolve(
        options?.method === 'POST' ? jsonResponse({ id: 'new-variant' }) : jsonResponse([]),
      ),
    );
    vi.stubGlobal('fetch', fetchMock);
    const warehouse = {
      id: 'warehouse-1',
      code: 'MAIN',
      name: 'انبار اصلی',
      isDefault: true,
      isActive: true,
      createdAt: product.createdAt,
      updatedAt: product.updatedAt,
    };
    render(
      <ProductVariantManager
        product={{ ...product, status: 'ACTIVE', sizeMode: 'NONE', salePriceToman: 10_000 }}
        sizes={[]}
        inventory={{ warehouses: [warehouse], canWrite: true }}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'افزودن تنوع' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'افزودن تنوع جدید' }));
    expect(dialog.getByRole('combobox', { name: 'انبار موجودی اولیه' })).toHaveTextContent(
      'پیش‌فرض',
    );
    const button = dialog.getByRole('button', { name: 'افزودن تنوع' });
    fireEvent.click(button);
    expect(
      dialog.getByText('برای تنوع مستقل محصول منتشرشده، موجودی اولیه را مشخص کنید. صفر مجاز است.'),
    ).toBeVisible();
    expect(fetchMock.mock.calls.filter(([, options]) => options?.method === 'POST')).toHaveLength(
      0,
    );

    fireEvent.change(dialog.getByLabelText('تعداد موجودی اولیه'), { target: { value: '۰' } });
    fireEvent.click(button);
    await waitFor(() =>
      expect(fetchMock.mock.calls.filter(([, options]) => options?.method === 'POST')).toHaveLength(
        1,
      ),
    );
    const [, options] = fetchMock.mock.calls.find(([, call]) => call?.method === 'POST')!;
    expect(JSON.parse(String(options?.body))).toMatchObject({
      initialInventory: { warehouseId: warehouse.id, quantity: 0 },
      idempotencyKey: expect.any(String),
    });
  });

  it('creates catalog sizes with normalized Persian numeric input', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse());
    vi.stubGlobal('fetch', fetchMock);
    render(<CatalogSizeManager sizes={sizes} sizeGroups={[ringSizeGroup]} />);

    fireEvent.click(screen.getByRole('button', { name: 'افزودن سایز' }));
    const dialog = await screen.findByRole('dialog', { name: 'افزودن سایز جدید' });
    fireEvent.change(within(dialog).getByLabelText(/کد سایز/), { target: { value: '54' } });
    fireEvent.change(within(dialog).getByLabelText(/عنوان نمایشی/), {
      target: { value: 'سایز ۵۴' },
    });
    fireEvent.change(within(dialog).getByLabelText(/ترتیب نمایش/), { target: { value: '۳' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'ذخیره سایز' }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/catalog/sizes',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({
          groupId: ringSizeGroup.id,
          code: '54',
          label: 'سایز ۵۴',
          sortOrder: 3,
          isActive: true,
        }),
      }),
    );
  });
});
