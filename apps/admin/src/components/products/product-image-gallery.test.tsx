import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, expect, it, vi } from 'vitest';

import {
  ProductImageGallery,
  type ProductImageEntry,
} from '@/components/products/product-image-gallery';
import { selectProductImageFiles } from '@/lib/catalog/product-image-selection';
import { ADMIN_MEDIA_UPLOAD_LIMIT_BYTES } from '@/lib/security/media-upload';

afterEach(() => vi.unstubAllGlobals());

it('accepts 10 MiB and rejects a file one byte larger without discarding the other selection', () => {
  const atLimit = new File(['a'], 'valid.png', { type: 'image/png' });
  const beyond = new File(['b'], 'too-large.png', { type: 'image/png' });
  Object.defineProperty(atLimit, 'size', { value: ADMIN_MEDIA_UPLOAD_LIMIT_BYTES });
  Object.defineProperty(beyond, 'size', { value: ADMIN_MEDIA_UPLOAD_LIMIT_BYTES + 1 });
  expect(selectProductImageFiles([beyond, atLimit], 2)).toEqual({
    accepted: [atLimit],
    rejected: [{ name: 'too-large.png', error: 'حجم فایل از ۱۰ مگابایت بیشتر است.' }],
  });
});

it('appends valid files, keeps earlier selections at the limit, and releases replaced and removed previews', async () => {
  const createObjectURL = vi.fn((file: File) => `blob:${file.name}`);
  const revokeObjectURL = vi.fn();
  const MockUrl = class extends URL {};
  Object.assign(MockUrl, { createObjectURL, revokeObjectURL });
  vi.stubGlobal('URL', MockUrl);

  const blankImage = (name: string) => new File(['image'], name, { type: 'image/png' });
  const entries = Array.from({ length: 10 }, (_, index) => ({
    id: `saved-${index}`,
    name: `تصویر تأمین‌کننده ${index}`,
    url: `/test/supplier-${index}.png`,
  }));
  function Gallery() {
    const [images, setImages] = useState<readonly ProductImageEntry[]>(entries);
    return (
      <ProductImageGallery
        entries={images}
        onAdd={(files) =>
          setImages((current) => [
            ...current,
            ...files.map((file) => ({ id: file.name, name: file.name, file })),
          ])
        }
        onReplace={(id, file) =>
          setImages((current) =>
            current.map((item) => (item.id === id ? { id, file, name: file.name } : item)),
          )
        }
        actions={({ id, name }) => (
          <button
            type="button"
            aria-label={`حذف ${name}`}
            onClick={() => setImages((current) => current.filter((entry) => entry.id !== id))}
          >
            حذف
          </button>
        )}
      />
    );
  }
  const { unmount } = render(<Gallery />);
  const picker = screen.getByLabelText('انتخاب تصاویر محصول از دستگاه');
  fireEvent.change(picker, { target: { files: [blankImage('first.png')] } });
  fireEvent.drop(picker.closest('label')!, {
    dataTransfer: {
      types: ['Files'],
      files: [
        new File(['bad'], 'invalid.svg', { type: 'image/svg+xml' }),
        blankImage('second.png'),
        blankImage('overflow.png'),
      ],
    },
  });
  expect(screen.getByText('۱۲ از ۱۲ تصویر')).toBeVisible();
  const errors = within(screen.getByRole('alert', { name: 'خطاهای انتخاب تصویر' }));
  expect(errors.getByText('invalid.svg')).toBeVisible();
  expect(errors.getByText('overflow.png')).toBeVisible();
  expect(screen.getByRole('img', { name: 'تصویر تأمین‌کننده 0' })).toBeVisible();
  await waitFor(() =>
    expect(screen.getByAltText('first.png')).toHaveAttribute('src', 'blob:first.png'),
  );

  fireEvent.click(screen.getByRole('button', { name: 'نمایش بزرگ first.png' }));
  expect(within(await screen.findByRole('dialog')).getByAltText('first.png')).toHaveAttribute(
    'src',
    'blob:first.png',
  );
  fireEvent.click(screen.getByRole('button', { name: 'بستن پیش‌نمایش' }));
  fireEvent.change(screen.getByLabelText('جایگزینی first.png'), {
    target: { files: [new File([], 'empty.png', { type: 'image/png' })] },
  });
  expect(screen.getByText(/empty\.png.*فایل خالی/)).toBeVisible();
  expect(screen.getByRole('button', { name: 'نمایش بزرگ first.png' })).toBeVisible();
  fireEvent.change(screen.getByLabelText('جایگزینی first.png'), {
    target: { files: [blankImage('replacement.png')] },
  });
  expect(screen.getByText('۱۲ از ۱۲ تصویر')).toBeVisible();
  await waitFor(() =>
    expect(screen.getByAltText('replacement.png')).toHaveAttribute('src', 'blob:replacement.png'),
  );
  expect(revokeObjectURL).toHaveBeenCalledWith('blob:first.png');
  fireEvent.click(screen.getByRole('button', { name: 'حذف second.png' }));
  expect(revokeObjectURL).toHaveBeenCalledWith('blob:second.png');
  unmount();
  expect(revokeObjectURL).toHaveBeenCalledWith('blob:replacement.png');
  expect(createObjectURL).toHaveBeenCalledTimes(3);
});
