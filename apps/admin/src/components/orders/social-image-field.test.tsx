import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, expect, it, vi } from 'vitest';

import { ADMIN_MEDIA_UPLOAD_LIMIT_BYTES } from '@/lib/security/media-upload';
import { SocialImageField } from './social-image-field';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function Fixture({ upload }: { upload: (file: File, signal: AbortSignal) => Promise<void> }) {
  const [product, setProduct] = useState<File | null>(null);
  const [receipt, setReceipt] = useState<File | null>(null);
  return (
    <>
      <input aria-label="نام مشتری" defaultValue="مشتری آزمایشی" />
      <SocialImageField
        id="item"
        imageLabel="تصویر محصول"
        file={product}
        uploadedLabel="بارگذاری شد"
        onSelect={async (file, signal) => {
          await upload(file, signal);
          setProduct(file);
        }}
        onRemove={() => setProduct(null)}
      />
      <SocialImageField
        id="receipt"
        imageLabel="تصویر رسید بانکی"
        file={receipt}
        uploadedLabel="آمادهٔ ارسال با ثبت سفارش"
        onSelect={setReceipt}
        onRemove={() => setReceipt(null)}
      />
    </>
  );
}

it('retries the product upload, previews both files locally and removes only the chosen file', async () => {
  const createObjectURL = vi.fn((file: File) => `blob:https://admin.local/${file.name}`);
  const revokeObjectURL = vi.fn();
  const nativeUrl = globalThis.URL;
  vi.stubGlobal(
    'URL',
    Object.assign(class extends nativeUrl {}, { createObjectURL, revokeObjectURL }),
  );
  const upload = vi
    .fn()
    .mockRejectedValueOnce(new Error('بارگذاری قطع شد.'))
    .mockResolvedValue(undefined);
  render(<Fixture upload={upload} />);

  const item = screen.getByRole('group', { name: 'آپلود تصویر محصول' });
  const receipt = screen.getByRole('group', { name: 'آپلود تصویر رسید بانکی' });
  const productFile = new File(['mock product'], 'product.webp', { type: 'image/webp' });
  const receiptFile = new File(['mock receipt'], 'receipt.png', { type: 'image/png' });

  fireEvent.change(within(item).getByLabelText('آپلود تصویر محصول'), {
    target: { files: [productFile] },
  });
  expect(await within(item).findByText('بارگذاری قطع شد.')).toBeVisible();
  fireEvent.change(within(receipt).getByLabelText('آپلود تصویر رسید بانکی'), {
    target: { files: [receiptFile] },
  });
  expect(await within(receipt).findByText('آمادهٔ ارسال با ثبت سفارش')).toBeVisible();
  expect(upload).toHaveBeenCalledTimes(1);

  fireEvent.click(within(item).getByRole('button', { name: 'تلاش مجدد برای بارگذاری' }));
  expect(await within(item).findByText('بارگذاری شد')).toBeVisible();
  expect(upload).toHaveBeenLastCalledWith(productFile, expect.any(AbortSignal));
  const openReceipt = await within(receipt).findByRole('button', {
    name: 'مشاهدهٔ تصویر رسید بانکی',
  });
  fireEvent.click(openReceipt);
  const dialog = await screen.findByRole('dialog', { name: 'تصویر رسید بانکی' });
  expect(within(dialog).getByRole('img', { name: 'تصویر رسید بانکی' })).toHaveAttribute(
    'src',
    'blob:https://admin.local/receipt.png',
  );
  fireEvent.click(within(dialog).getByRole('button', { name: 'بستن' }));

  fireEvent.click(within(item).getByRole('button', { name: 'حذف تصویر محصول' }));
  expect(within(item).getByRole('button', { name: 'انتخاب تصویر' })).toBeVisible();
  expect(within(receipt).getByRole('button', { name: 'مشاهدهٔ تصویر رسید بانکی' })).toBeVisible();
  expect(screen.getByRole('textbox', { name: 'نام مشتری' })).toHaveValue('مشتری آزمایشی');
  expect(revokeObjectURL).toHaveBeenCalledWith('blob:https://admin.local/product.webp');
  fireEvent.change(within(item).getByLabelText('آپلود تصویر محصول'), {
    target: { files: [productFile] },
  });
  await waitFor(() => expect(upload).toHaveBeenCalledTimes(3));
});

it('rejects unsupported, empty and oversized files without sending them', () => {
  const upload = vi.fn();
  render(<Fixture upload={upload} />);
  const input = screen.getByLabelText('آپلود تصویر محصول', { selector: 'input' });
  for (const file of [
    new File(['mock'], 'not-image.svg', { type: 'image/svg+xml' }),
    new File([], 'empty.jpg', { type: 'image/jpeg' }),
  ]) {
    fireEvent.change(input, { target: { files: [file] } });
    expect(screen.getByText('یک تصویر معتبر با فرمت JPEG، PNG یا WebP انتخاب کنید.')).toBeVisible();
  }
  const overLimit = new File([new Uint8Array(ADMIN_MEDIA_UPLOAD_LIMIT_BYTES + 1)], 'big.png', {
    type: 'image/png',
  });
  fireEvent.change(input, { target: { files: [overLimit] } });
  expect(screen.getByText('اندازهٔ تصویر نباید از ۱۰ مگابایت بیشتر باشد.')).toBeVisible();
  expect(upload).not.toHaveBeenCalled();
});
