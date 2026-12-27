import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { BottomSheet, BottomSheetContent, BottomSheetTrigger } from '@/components/ui/bottom-sheet';
import { Dialog, DialogContent, DialogTrigger } from '@/components/ui/dialog';
import { AttachmentFilePicker } from './attachment-file-picker';
import { AttachmentGallery } from './attachment-gallery';
import type { Attachment } from './attachment-types';

const createObjectURL = vi.fn<(blob: Blob) => string>();
const revokeObjectURL = vi.fn();
const firstPath = '/api/finance/current-expenses/12345678-0000-4000-8000-000000000001/documents/';
const otherPath = '/api/finance/current-expenses/12345678-0000-4000-8000-000000000002/documents/';
const png = new File(['mock document'], 'receipt.png', { type: 'image/png' });
const pdf = new File(['mock document'], 'invoice.pdf', { type: 'application/pdf' });

beforeEach(() => {
  const nativeUrl = globalThis.URL;
  let created = 0;
  createObjectURL.mockImplementation(() => `blob:https://admin.local/${++created}`);
  vi.stubGlobal(
    'URL',
    Object.assign(class extends nativeUrl {}, { createObjectURL, revokeObjectURL }),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function Picker({
  single = false,
  loading = false,
  error,
}: {
  single?: boolean;
  loading?: boolean;
  error?: string;
}) {
  const [files, setFiles] = useState<File[]>([]);
  return (
    <>
      <AttachmentFilePicker
        label="مستند پرداخت"
        formats={single ? ['image/png'] : ['image/png', 'application/pdf']}
        maxBytes={1024 * 1024}
        maxFiles={single ? 1 : 2}
        required={single}
        files={files}
        onFilesChange={setFiles}
        loading={loading}
        error={error}
      />
      <button onClick={() => setFiles([])}>پاک‌سازی پس از ثبت</button>
    </>
  );
}

function chooseFiles(...files: File[]) {
  fireEvent.change(screen.getByLabelText('مستند پرداخت', { selector: 'input' }), {
    target: { files },
  });
}

it('previews several local files, handles PDF, replaces and removes individual files and releases URLs on reset', async () => {
  render(<Picker />);
  chooseFiles(png, pdf);
  expect(await screen.findByRole('button', { name: 'مشاهدهٔ receipt.png' })).toBeVisible();
  expect(screen.getByText('PDF', { exact: true })).toBeVisible();
  expect(screen.queryByRole('button', { name: 'مشاهدهٔ invoice.pdf' })).toBeNull();
  expect(createObjectURL).toHaveBeenCalledTimes(1);

  const replacePicker = screen.getByLabelText('مستند پرداخت', { selector: 'input' });
  fireEvent.click(screen.getByRole('button', { name: 'جایگزینی receipt.png' }));
  expect(replacePicker).not.toHaveAttribute('multiple');
  chooseFiles(new File(['new document'], 'replacement.png', { type: 'image/png' }));
  expect(await screen.findByRole('button', { name: 'مشاهدهٔ replacement.png' })).toBeVisible();
  expect(revokeObjectURL).toHaveBeenCalledWith('blob:https://admin.local/1');
  expect(screen.getByText('invoice.pdf')).toBeVisible();

  fireEvent.click(screen.getByRole('button', { name: 'حذف invoice.pdf' }));
  expect(screen.queryByText('invoice.pdf')).toBeNull();
  await waitFor(() => expect(screen.getByRole('button', { name: 'انتخاب فایل' })).toHaveFocus());
  fireEvent.click(screen.getByRole('button', { name: 'پاک‌سازی پس از ثبت' }));
  expect(screen.queryByText('replacement.png')).toBeNull();
  expect(revokeObjectURL).toHaveBeenCalledWith('blob:https://admin.local/2');
});

it('enforces count, required label, format and size, and keeps the selected file on submission error', async () => {
  const { rerender } = render(<Picker single />);
  expect(screen.getByText('(الزامی)')).toBeVisible();
  chooseFiles(png, png);
  expect(screen.getByRole('alert')).toHaveTextContent('حداکثر ۱ فایل');
  chooseFiles(pdf);
  expect(screen.getByRole('alert')).toHaveTextContent('فرمت PNG');
  chooseFiles(new File([new Uint8Array(1024 * 1024 + 1)], 'big.png', { type: 'image/png' }));
  expect(screen.getByRole('alert')).toHaveTextContent('حجم نامعتبر');
  chooseFiles(png);
  expect(await screen.findByText('receipt.png')).toBeVisible();
  rerender(<Picker single loading />);
  expect(screen.getByRole('button', { name: 'در حال ارسال فایل‌ها…' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'حذف receipt.png' })).toBeDisabled();
  rerender(<Picker single error="ارسال انجام نشد." />);
  expect(screen.getByRole('alert')).toHaveTextContent('ارسال انجام نشد.');
  expect(screen.getByText('receipt.png')).toBeVisible();
});

it.each([
  { Root: Dialog, Trigger: DialogTrigger, Content: DialogContent },
  { Root: BottomSheet, Trigger: BottomSheetTrigger, Content: BottomSheetContent },
])(
  'closes the image viewer on Escape while preserving the parent and returning thumbnail focus',
  async ({ Root, Trigger, Content }) => {
    render(
      <Root>
        <Trigger>باز کردن فرم</Trigger>
        <Content title="فرم آزمایشی">
          <Picker />
        </Content>
      </Root>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'باز کردن فرم' }));
    chooseFiles(png);
    const thumbnail = await screen.findByRole('button', { name: 'مشاهدهٔ receipt.png' });
    fireEvent.click(thumbnail);
    const viewer = screen.getByRole('dialog', { name: 'receipt.png' });
    fireEvent.click(within(viewer).getByRole('button', { name: 'بزرگ‌نمایی' }));
    expect(within(viewer).getByText('۱۵۰٪')).toBeVisible();
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(viewer).not.toBeInTheDocument());
    expect(screen.getByRole('dialog', { name: 'فرم آزمایشی' })).toBeVisible();
    await waitFor(() => expect(thumbnail).toHaveFocus());
    fireEvent.click(thumbnail);
    expect(
      within(screen.getByRole('dialog', { name: 'receipt.png' })).getByText('۱۰۰٪'),
    ).toBeVisible();
  },
);

it.each([
  { Root: Dialog, Trigger: DialogTrigger, Content: DialogContent },
  { Root: BottomSheet, Trigger: BottomSheetTrigger, Content: BottomSheetContent },
])(
  'consumes Escape on the thumbnail in the same event turn as opening the viewer',
  async ({ Root, Trigger, Content }) => {
    render(
      <Root>
        <Trigger>باز کردن فرم</Trigger>
        <Content title="فرم آزمایشی">
          <Picker />
        </Content>
      </Root>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'باز کردن فرم' }));
    chooseFiles(png);
    const thumbnail = await screen.findByRole('button', { name: 'مشاهدهٔ receipt.png' });
    thumbnail.focus();
    act(() => {
      thumbnail.click();
      expect(thumbnail).toHaveFocus();
      expect(screen.queryByRole('dialog', { name: 'receipt.png' })).not.toBeInTheDocument();
      expect(fireEvent.keyDown(thumbnail, { key: 'Escape' })).toBe(false);
    });

    expect(screen.queryByRole('dialog', { name: 'receipt.png' })).not.toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'فرم آزمایشی' })).toBeVisible();
    expect(thumbnail).toHaveFocus();
    fireEvent.keyDown(thumbnail, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  },
);

function saved(id: number, title: string, mimeType = 'image/png', path = firstPath): Attachment {
  const documentId = `23456789-0000-4000-8000-${String(id).padStart(12, '0')}`;
  return { id: documentId, source: 'saved', title, mimeType, downloadPath: path + documentId };
}

function gallery(items: Attachment[], key = 'first') {
  return <AttachmentGallery scopeKey={key} groups={[{ id: 'receipts', title: 'رسیدها', items }]} />;
}

function imageResponse() {
  return new Response('mock image', { headers: { 'Content-Type': 'application/octet-stream' } });
}

it('loads a private image only when visible, preserves its download and never fetches a PDF for preview', async () => {
  const fetch = vi.fn().mockResolvedValue(imageResponse());
  vi.stubGlobal('fetch', fetch);
  let reveal: (() => void) | undefined;
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(callback: IntersectionObserverCallback) {
        reveal = () =>
          callback(
            [{ isIntersecting: true } as IntersectionObserverEntry],
            this as unknown as IntersectionObserver,
          );
      }

      observe() {}
      disconnect() {}
    },
  );
  const picture = saved(1, 'رسید آزمایشی');
  const invoice = saved(2, 'فاکتور آزمایشی', 'application/pdf');
  render(gallery([picture, invoice]));
  expect(fetch).not.toHaveBeenCalled();
  act(() => reveal?.());
  const open = await screen.findByRole('button', { name: 'مشاهدهٔ رسید آزمایشی' });
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(fetch).toHaveBeenCalledWith(
    firstPath + picture.id,
    expect.objectContaining({
      cache: 'no-store',
      credentials: 'same-origin',
      redirect: 'error',
    }),
  );
  expect(createObjectURL.mock.calls[0][0].type).toBe('image/png');
  expect(screen.getByRole('link', { name: 'دریافت فایل اصلی فاکتور آزمایشی' })).toHaveAttribute(
    'href',
    firstPath + invoice.id,
  );
  fireEvent.click(open);
  expect(
    within(screen.getByRole('dialog', { name: 'رسید آزمایشی' })).getByRole('link', {
      name: 'دریافت فایل اصلی',
    }),
  ).toHaveAttribute('href', firstPath + picture.id);
});

it('limits simultaneous private previews and cancels queued and active requests when the record changes', async () => {
  const fetch = vi.fn(
    (_path: string, init: RequestInit) =>
      new Promise<Response>((_, reject) => {
        init.signal?.addEventListener('abort', () =>
          reject(new DOMException('Aborted', 'AbortError')),
        );
      }),
  );
  vi.stubGlobal('fetch', fetch);
  const items = [1, 2, 3, 4, 5].map((id) => saved(id, `رسید ${id}`));
  const { rerender } = render(gallery(items));
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(3));
  const initialSignals = fetch.mock.calls.map(([, options]) => options.signal);
  rerender(gallery([saved(9, 'فایل جدید', 'image/png', otherPath)], 'second'));
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(4));
  expect(initialSignals.every((signal) => signal?.aborted)).toBe(true);
  expect(fetch.mock.calls[3][0]).toContain(otherPath);
  expect(screen.queryByText('رسید 1')).toBeNull();
});

it('releases a loaded preview on record change and rejects invalid responses and foreign paths', async () => {
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(imageResponse())
    .mockResolvedValueOnce(new Response('forbidden', { status: 403 }));
  vi.stubGlobal('fetch', fetch);
  const { rerender } = render(gallery([saved(1, 'رسید قبلی')]));
  await screen.findByRole('button', { name: 'مشاهدهٔ رسید قبلی' });
  rerender(
    gallery(
      [
        saved(3, 'رسید بدون مجوز', 'image/png', otherPath),
        saved(4, 'تصویر بیرونی', 'image/png', 'https://example.test/'),
      ],
      'second',
    ),
  );
  expect(await screen.findByText('پیش‌نمایش در دسترس نیست.')).toBeVisible();
  expect(revokeObjectURL).toHaveBeenCalledWith('blob:https://admin.local/1');
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(screen.queryByRole('link', { name: 'دریافت فایل اصلی تصویر بیرونی' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'مشاهدهٔ رسید بدون مجوز' })).toBeNull();
});

it('accepts a trusted payment image header and refuses a non-image response for a listed image', async () => {
  const paymentPath = '/api/payment-receipts/12345678-0000-4000-8000-000000000001';
  const fetch = vi.fn((path: string) =>
    Promise.resolve(
      path === paymentPath
        ? new Response('mock receipt', { headers: { 'Content-Type': 'image/webp' } })
        : new Response('<html>unexpected</html>', { headers: { 'Content-Type': 'text/html' } }),
    ),
  );
  vi.stubGlobal('fetch', fetch);
  render(
    gallery([
      { source: 'saved', id: 'payment', title: 'رسید پرداخت', downloadPath: paymentPath },
      saved(3, 'پاسخ غیرتصویری'),
    ]),
  );
  expect(await screen.findByRole('button', { name: 'مشاهدهٔ رسید پرداخت' })).toBeVisible();
  expect(await screen.findByText('پیش‌نمایش در دسترس نیست.')).toBeVisible();
  expect(createObjectURL).toHaveBeenCalledTimes(1);
  expect(createObjectURL.mock.calls[0][0].type).toBe('image/webp');
});
