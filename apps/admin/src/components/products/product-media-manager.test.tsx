import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ProductMediaManager } from '@/components/products/product-media-manager';
import type { AdminProductMedia } from '@/lib/catalog/catalog-model';

const router = vi.hoisted(() => ({ refresh: vi.fn() }));

vi.mock('next/navigation', () => ({ useRouter: () => router }));

afterEach(() => vi.unstubAllGlobals());

const media: readonly AdminProductMedia[] = [
  {
    id: '10000000-0000-4000-8000-000000000001',
    url: 'http://localhost:3000/media/catalog/front.webp',
    altText: 'نمای روبه‌رو',
    isPrimary: true,
    sortOrder: 0,
    mimeType: 'image/webp',
    originalName: 'front.webp',
    sizeBytes: 2048,
    width: null,
    height: null,
  },
  {
    id: '10000000-0000-4000-8000-000000000002',
    url: 'http://localhost:3000/media/catalog/side.webp',
    altText: 'نمای کنار',
    isPrimary: false,
    sortOrder: 1,
    mimeType: 'image/webp',
    originalName: 'side.webp',
    sizeBytes: 4096,
    width: null,
    height: null,
  },
];

function jsonResponse(body: unknown = { success: true }): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('ProductMediaManager', () => {
  it('opens gallery details and can select the primary image', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse());
    vi.stubGlobal('fetch', fetchMock);
    render(<ProductMediaManager productId="product-1" productName="انگشتر نقره" media={media} />);

    expect(screen.getByRole('heading', { name: 'تصاویر محصول' })).toBeInTheDocument();
    expect(screen.getByAltText('نمای روبه‌رو')).toBeInTheDocument();
    expect(screen.getByText('تصویر اصلی')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'جزئیات و ویرایش side.webp' }));
    expect(await screen.findByRole('dialog', { name: 'تصویر ۲' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'انتخاب به‌عنوان اصلی' }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/catalog/products/product-1/media',
      expect.objectContaining({
        method: 'PATCH',
        body: JSON.stringify({
          mediaIds: [media[1]!.id, media[0]!.id],
          expectedMediaIds: media.map(({ id }) => id),
        }),
      }),
    );
    expect(router.refresh).toHaveBeenCalled();
  });

  it('warns about missing alt text and does not allow saving an empty alt', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse());
    vi.stubGlobal('fetch', fetchMock);
    render(
      <ProductMediaManager
        productId="product-1"
        productName="انگشتر نقره"
        media={[{ ...media[0], altText: null }]}
      />,
    );

    expect(screen.getByText(/۱ تصویر متن جایگزین اختصاصی ندارد/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'جزئیات و ویرایش front.webp' }));
    const altInput = await screen.findByLabelText('متن جایگزین');
    fireEvent.change(altInput, { target: { value: '   ' } });
    fireEvent.click(screen.getByRole('button', { name: 'ذخیره متن جایگزین' }));

    expect(
      within(screen.getByRole('dialog')).getByText(
        'برای تصاویر محصول متن جایگزین توصیفی الزامی است.',
      ),
    ).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('uploads selected local files through the same-origin admin BFF', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(media[0]));
    vi.stubGlobal('fetch', fetchMock);
    render(<ProductMediaManager productId="product-1" productName="انگشتر نقره" media={[]} />);

    const input = screen.getByLabelText('انتخاب تصاویر محصول از دستگاه');
    const file = new File(['image'], 'ring.webp', { type: 'image/webp' });
    fireEvent.change(input, { target: { files: [file] } });
    fireEvent.click(screen.getByRole('button', { name: /بارگذاری ۱ تصویر/ }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const [path, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(path).toBe('/api/catalog/products/product-1/media');
    expect(init.method).toBe('POST');
    expect(init.body).toBeInstanceOf(FormData);
    expect(router.refresh).toHaveBeenCalled();
  });

  it('keeps only the unsuccessful photo queued and supports replacement when the gallery is full', async () => {
    const saved = Array.from({ length: 10 }, (_, index) => ({
      ...media[1],
      id: `saved-${index}`,
      originalName: `saved-${index}.webp`,
      sortOrder: index,
    }));
    const added = { ...media[0], id: 'added-0', originalName: 'one.png', sortOrder: 10 };
    const another = { ...media[1], id: 'added-1', originalName: 'two.png', sortOrder: 11 };
    const replacement = { ...saved[0]!, id: 'replacement', originalName: 'replacement.png' };
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(added))
      .mockResolvedValueOnce(Response.json({ message: 'خطای تصویر آزمایشی' }, { status: 400 }))
      .mockResolvedValueOnce(jsonResponse(another))
      .mockResolvedValueOnce(jsonResponse(replacement));
    vi.stubGlobal('fetch', fetchMock);
    render(<ProductMediaManager productId="product-1" productName="انگشتر" media={saved} />);

    const picker = screen.getByLabelText('انتخاب تصاویر محصول از دستگاه');
    const one = new File(['one'], 'one.png', { type: 'image/png' });
    const two = new File(['two'], 'two.png', { type: 'image/png' });
    fireEvent.change(picker, { target: { files: [one] } });
    fireEvent.change(picker, { target: { files: [two] } });
    fireEvent.click(screen.getByRole('button', { name: 'بارگذاری ۲ تصویر' }));
    expect(await screen.findByText('خطای تصویر آزمایشی')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'بارگذاری ۱ تصویر' }));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'جزئیات و ویرایش two.png' })).toBeVisible(),
    );
    expect((fetchMock.mock.calls[2]![1].body as FormData).get('file')).toMatchObject({
      name: 'two.png',
    });
    expect(picker).toBeDisabled();

    fireEvent.change(screen.getByLabelText('جایگزینی saved-0.webp'), {
      target: { files: [new File(['new'], 'replacement.png', { type: 'image/png' })] },
    });
    fireEvent.click(screen.getByRole('button', { name: 'بارگذاری ۱ تصویر' }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(4));
    expect(fetchMock.mock.calls[3]![0]).toBe('/api/catalog/products/product-1/media/saved-0');
    expect(await screen.findByText('۱۲ از ۱۲ تصویر')).toBeVisible();
  });
});
