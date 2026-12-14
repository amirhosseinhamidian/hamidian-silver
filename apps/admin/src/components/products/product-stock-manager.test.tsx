import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { ProductStockManager } from '@/components/products/product-stock-manager';

afterEach(() => vi.unstubAllGlobals());

const warehouse = {
  id: 'warehouse-1',
  code: 'MAIN',
  name: 'انبار اصلی',
  isDefault: true,
  isActive: true,
  createdAt: '2026-12-12T10:00:00.000Z',
  updatedAt: '2026-12-12T10:00:00.000Z',
};
const stamp = '2026-12-12T10:00:00.000Z';
const fixture = {
  warehouse,
  product: { id: 'product-1', name: 'انگشتر', slug: 'silver-ring', status: 'ACTIVE' },
  variant: { id: 'variant-1', sku: 'RING-52', name: 'انگشتر نقره', isActive: true },
  inventoryMode: 'OWN',
  inventoryId: 'inventory-1',
  onHand: 5,
  reserved: 2,
  available: 3,
  lowStockThreshold: 0,
  updatedAt: stamp,
};

it('allows viewing balances without inventory write and shows calculated bundle balances', async () => {
  const fetchMock = vi.fn().mockResolvedValue(
    Response.json([
      fixture,
      {
        ...fixture,
        inventoryMode: 'COMPONENTS',
        inventoryId: null,
        variant: { ...fixture.variant, id: 'bundle', sku: 'BUNDLE' },
        onHand: 2,
        reserved: 1,
        available: 1,
      },
    ]),
  );
  vi.stubGlobal('fetch', fetchMock);
  render(
    <ProductStockManager
      productId="product-1"
      revision="1"
      warehouses={[warehouse]}
      canWrite={false}
    />,
  );

  expect(await screen.findByText('RING-52')).toBeVisible();
  expect(screen.getByText('رزرو')).toBeVisible();
  expect(screen.getByText('اثر رزرو اجزا')).toBeVisible();
  expect(screen.getByRole('combobox', { name: 'انبار' })).toHaveTextContent('انبار اصلی (پیش‌فرض)');
  expect(screen.queryByRole('button', { name: /اصلاح موجودی/ })).not.toBeInTheDocument();
  expect(fetchMock).toHaveBeenCalledWith(
    '/api/inventory/stock/catalog?productId=product-1&warehouseId=warehouse-1',
    expect.anything(),
  );
});

it('rechecks a conflict, preserves the reason, and retries an ambiguous adjustment with the same body', async () => {
  const newStamp = '2026-12-12T10:05:00.000Z';
  const current = { ...fixture, updatedAt: newStamp, reserved: 3, available: 2 };
  const fetchMock = vi
    .fn()
    .mockResolvedValueOnce(Response.json([fixture]))
    .mockResolvedValueOnce(
      Response.json({ error: { message: 'رزرو تغییر کرده است.' } }, { status: 409 }),
    )
    .mockResolvedValueOnce(Response.json([current]))
    .mockRejectedValueOnce(new Error('connection lost'))
    .mockResolvedValueOnce(
      Response.json({ variantId: 'variant-1', warehouseId: warehouse.id }, { status: 201 }),
    )
    .mockResolvedValueOnce(Response.json([{ ...current, onHand: 4, available: 1 }]));
  vi.stubGlobal('fetch', fetchMock);
  render(
    <ProductStockManager productId="product-1" revision="1" warehouses={[warehouse]} canWrite />,
  );
  fireEvent.click(await screen.findByRole('button', { name: 'اصلاح موجودی RING-52' }));
  const dialog = within(screen.getByRole('dialog'));
  fireEvent.change(dialog.getByLabelText('تغییر تعداد'), { target: { value: '−۱' } });
  fireEvent.change(dialog.getByLabelText(/دلیل اصلاح/), { target: { value: 'اصلاح شمارش' } });
  expect(dialog.getByText('موجودی پیشنهادی')).toBeVisible();
  fireEvent.click(dialog.getByRole('button', { name: 'ثبت اصلاح موجودی' }));
  expect(await dialog.findByText('رزرو تغییر کرده است.')).toBeVisible();
  fireEvent.click(dialog.getByRole('button', { name: 'خواندن موجودی تازه' }));
  fireEvent.click(await dialog.findByRole('button', { name: 'ثبت اصلاح موجودی' }));
  const followUp = await dialog.findByRole('button', { name: 'پیگیری همان اصلاح' });
  expect(dialog.getByLabelText(/دلیل اصلاح/)).toBeDisabled();
  fireEvent.click(followUp);

  expect(await screen.findByText('اصلاح موجودی ثبت شد.')).toBeVisible();
  expect(fetchMock.mock.calls[3][1].body).toBe(fetchMock.mock.calls[4][1].body);
  const original = JSON.parse(fetchMock.mock.calls[1][1].body);
  const reviewed = JSON.parse(fetchMock.mock.calls[3][1].body);
  expect(reviewed).toMatchObject({
    onHandDelta: -1,
    reason: 'اصلاح شمارش',
    expected: { onHand: 5, reserved: 3, updatedAt: newStamp },
  });
  expect(reviewed.idempotencyKey).not.toBe(original.idempotencyKey);
});
