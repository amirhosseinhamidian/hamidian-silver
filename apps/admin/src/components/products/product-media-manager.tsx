'use client';

import { useRouter } from 'next/navigation';
import { useRef, useState, type FormEvent } from 'react';

import { ProductImageGallery } from '@/components/products/product-image-gallery';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/form-control';
import { FormField } from '@/components/ui/form-field';
import { parseProductMedia, type AdminProductMedia } from '@/lib/catalog/catalog-model';
import {
  localProductImage,
  moveProductImage,
  productImageError,
  PRODUCT_IMAGE_LIMIT,
  uploadCatalogImage,
  type LocalProductImage,
} from '@/lib/catalog/product-image-selection';
import { formatAdminInteger } from '@/lib/presentation/formatters';

type ProductMediaManagerProps = Readonly<{
  productId: string;
  productName: string;
  media: readonly AdminProductMedia[];
}>;

export function ProductMediaManager({ productId, productName, media }: ProductMediaManagerProps) {
  const router = useRouter();
  const [view, setView] = useState<{
    base: readonly AdminProductMedia[];
    items: readonly AdminProductMedia[];
  }>();
  const saved = view?.base === media ? view.items : media;
  const [files, setFiles] = useState<readonly LocalProductImage[]>([]);
  const [replacements, setReplacements] = useState<Record<string, File>>({});
  const [fileErrors, setFileErrors] = useState<Record<string, string>>({});
  const [pending, setPending] = useState<string>();
  const [error, setError] = useState('');
  const busy = useRef(false);
  const endpoint = `/api/catalog/products/${productId}/media`;
  const missingAltCount = saved.filter((image) => !image.altText?.trim()).length;

  function setSaved(items: readonly AdminProductMedia[]) {
    setView({ base: media, items });
  }

  function clearFileState(id: string) {
    setReplacements((current) =>
      Object.fromEntries(Object.entries(current).filter(([key]) => key !== id)),
    );
    setFileErrors((current) =>
      Object.fromEntries(Object.entries(current).filter(([key]) => key !== id)),
    );
  }

  async function mutate(operation: string, work: () => Promise<boolean>) {
    if (busy.current) return;
    busy.current = true;
    setPending(operation);
    setError('');
    try {
      if (await work()) router.refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : productImageError(null));
    } finally {
      busy.current = false;
      setPending(undefined);
    }
  }

  async function request(path: string, method: 'PATCH' | 'DELETE', body?: unknown) {
    const response = await fetch(path, {
      method,
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const result = await response.json().catch(() => null);
    if (!response.ok) {
      if (response.status === 409) router.refresh();
      throw new Error(productImageError(result));
    }
    return result;
  }

  async function upload() {
    await mutate('upload', async () => {
      const uploaded = new Set<string>();
      const failures: Record<string, string> = {};
      const next = [...saved];
      const jobs = [
        ...saved.flatMap(({ id }) =>
          replacements[id]
            ? [{ id, file: replacements[id], altText: undefined, replace: true as const }]
            : [],
        ),
        ...files.map(({ id, file, altText }) => ({ id, file, altText, replace: false as const })),
      ];
      for (const { id, file, replace, altText } of jobs) {
        try {
          const result = await uploadCatalogImage(
            replace ? `${endpoint}/${id}` : endpoint,
            file,
            replace ? undefined : altText?.trim() || productName,
          );
          const image = parseProductMedia(result);
          if (!image)
            throw new Error('نتیجهٔ بارگذاری دریافت نشد. گالری ذخیره‌شده را بازبینی کنید.');
          if (replace) {
            const index = next.findIndex((item) => item.id === id);
            next[index] = image;
          } else {
            next.push(image);
          }
          uploaded.add(id);
        } catch (caught) {
          failures[id] = caught instanceof Error ? caught.message : productImageError(null);
        }
      }
      setFileErrors(failures);
      if (uploaded.size === 0) return false;
      setSaved(next);
      setFiles((current) => current.filter(({ id }) => !uploaded.has(id)));
      setReplacements((current) =>
        Object.fromEntries(Object.entries(current).filter(([id]) => !uploaded.has(id))),
      );
      return true;
    });
  }

  function saveAltText(event: FormEvent<HTMLFormElement>, image: AdminProductMedia) {
    event.preventDefault();
    const altText = String(new FormData(event.currentTarget).get('altText') ?? '').trim();
    if (!altText) {
      setError('برای تصاویر محصول متن جایگزین توصیفی الزامی است.');
      return;
    }
    void mutate(`edit-${image.id}`, async () => {
      const result = await request(`${endpoint}/${image.id}`, 'PATCH', {
        altText,
        expectedAltText: image.altText,
      });
      const updated = parseProductMedia(result);
      if (updated) setSaved(saved.map((item) => (item.id === image.id ? updated : item)));
      return true;
    });
  }

  function reorder(id: string, position: number) {
    const next = moveProductImage(saved, id, position);
    if (next === saved) return;
    void mutate('order', async () => {
      const result = await request(endpoint, 'PATCH', {
        mediaIds: next.map(({ id }) => id),
        expectedMediaIds: saved.map(({ id }) => id),
      });
      const updated = Array.isArray(result) ? result.map(parseProductMedia) : [];
      if (updated.length === next.length && updated.every((item) => item !== null))
        setSaved(updated);
      return true;
    });
  }

  function remove(image: AdminProductMedia) {
    if (!window.confirm('این تصویر از محصول حذف شود؟')) return;
    void mutate(`remove-${image.id}`, async () => {
      await request(`${endpoint}/${image.id}`, 'DELETE');
      setSaved(
        saved
          .filter(({ id }) => id !== image.id)
          .map((item, index) =>
            image.isPrimary && index === 0 ? { ...item, isPrimary: true } : item,
          ),
      );
      clearFileState(image.id);
      return true;
    });
  }

  const unsavedCount = files.length + saved.filter(({ id }) => replacements[id]).length;
  return (
    <ProductImageGallery
      disabled={Boolean(pending)}
      entries={[
        ...saved.map((image, index) => ({
          id: image.id,
          name:
            replacements[image.id]?.name ??
            image.originalName ??
            image.altText ??
            `تصویر ${formatAdminInteger(index + 1)}`,
          altText: image.altText ?? `تصویر ${productName}`,
          url: image.url,
          file: replacements[image.id],
          replacing: Boolean(replacements[image.id]),
          primary: image.isPrimary,
          saved: true,
          orderGroup: 'saved' as const,
          error: fileErrors[image.id],
        })),
        ...files.map(({ id, file, altText }) => ({
          id,
          name: file.name,
          file,
          altText: altText?.trim() || productName,
          orderGroup: 'pending' as const,
          error: fileErrors[id],
        })),
      ]}
      onAdd={(selected) => {
        const added = selected.map(localProductImage);
        setFiles((current) =>
          [...current, ...added].slice(0, Math.max(0, PRODUCT_IMAGE_LIMIT - saved.length)),
        );
      }}
      onReplace={(id, file) => {
        clearFileState(id);
        if (saved.some((image) => image.id === id))
          setReplacements((current) => ({ ...current, [id]: file }));
        else
          setFiles((current) =>
            current.map((image) => (image.id === id ? { ...image, file } : image)),
          );
      }}
      onMove={(id, targetId) => {
        const savedIndex = saved.findIndex((image) => image.id === targetId);
        if (savedIndex >= 0) reorder(id, savedIndex);
        else
          setFiles((current) =>
            moveProductImage(
              current,
              id,
              current.findIndex((image) => image.id === targetId),
            ),
          );
      }}
      onMakePrimary={(id) => reorder(id, 0)}
      actions={(entry) =>
        entry.saved ? (
          entry.replacing ? (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={Boolean(pending)}
              onClick={() => clearFileState(entry.id)}
            >
              لغو جایگزینی
            </Button>
          ) : null
        ) : (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={Boolean(pending)}
            aria-label={`حذف ${entry.name}`}
            onClick={() => {
              setFiles((current) => current.filter(({ id }) => id !== entry.id));
              clearFileState(entry.id);
            }}
          >
            حذف
          </Button>
        )
      }
      details={(entry) => {
        const image = saved.find(({ id }) => id === entry.id);
        if (!image)
          return (
            <FormField id={`new-alt-${entry.id}`} label="متن جایگزین" className="mt-4">
              {(props) => (
                <Input
                  {...props}
                  placeholder={productName}
                  maxLength={255}
                  disabled={Boolean(pending)}
                  value={files.find(({ id }) => id === entry.id)?.altText ?? ''}
                  onChange={(event) => {
                    const altText = event.currentTarget.value;
                    setFiles((current) =>
                      current.map((item) => (item.id === entry.id ? { ...item, altText } : item)),
                    );
                  }}
                />
              )}
            </FormField>
          );
        return (
          <div className="mt-4 space-y-3">
            {error ? <Alert tone="danger">{error}</Alert> : null}
            <dl className="grid grid-cols-2 gap-2 text-xs text-[var(--admin-color-muted)]">
              <div>
                <dt>حجم فایل</dt>
                <dd>
                  {formatAdminInteger(Math.ceil((entry.file?.size ?? image.sizeBytes) / 1024))}{' '}
                  کیلوبایت
                </dd>
              </div>
              <div>
                <dt>فرمت</dt>
                <dd>
                  <bdi>{entry.file?.type ?? image.mimeType}</bdi>
                </dd>
              </div>
            </dl>
            <form
              key={`${image.id}-${image.altText}`}
              onSubmit={(event) => saveAltText(event, image)}
              className="space-y-3"
            >
              <FormField
                id={`alt-${image.id}`}
                label="متن جایگزین"
                hint="تصویر را با عبارتی کوتاه توصیف کنید."
              >
                {(props) => (
                  <Input
                    {...props}
                    name="altText"
                    defaultValue={image.altText ?? ''}
                    maxLength={255}
                    required
                  />
                )}
              </FormField>
              <Button type="submit" variant="outline" disabled={Boolean(pending)}>
                ذخیره متن جایگزین
              </Button>
            </form>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="secondary"
                disabled={image.isPrimary || Boolean(pending)}
                onClick={() => reorder(image.id, 0)}
              >
                انتخاب به‌عنوان اصلی
              </Button>
              <Button
                type="button"
                variant="danger"
                disabled={Boolean(pending)}
                onClick={() => remove(image)}
              >
                حذف از محصول
              </Button>
            </div>
          </div>
        );
      }}
    >
      {error ? (
        <Alert tone="danger" className="mt-3">
          {error}
        </Alert>
      ) : null}
      {missingAltCount > 0 ? (
        <Alert tone="warning" className="mt-3">
          {formatAdminInteger(missingAltCount)} تصویر متن جایگزین اختصاصی ندارد.
        </Alert>
      ) : null}
      {unsavedCount ? (
        <div className="mt-4 flex flex-wrap items-end gap-3">
          <Button
            type="button"
            loading={pending === 'upload'}
            disabled={Boolean(pending)}
            onClick={() => void upload()}
          >
            بارگذاری {formatAdminInteger(unsavedCount)} تصویر
          </Button>
        </div>
      ) : null}
    </ProductImageGallery>
  );
}
