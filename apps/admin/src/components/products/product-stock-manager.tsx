'use client';

import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { Alert } from '@/components/ui/alert';
import { BottomSheet, BottomSheetContent, BottomSheetTrigger } from '@/components/ui/bottom-sheet';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { FormField } from '@/components/ui/form-field';
import { Input, Textarea } from '@/components/ui/form-control';
import { Select } from '@/components/ui/select';
import {
  catalogCreationBody,
  needsCatalogCreationRetry,
} from '@/lib/catalog/catalog-creation-request';
import {
  parseInventoryCatalog,
  type AdminInventoryItem,
  type AdminWarehouse,
} from '@/lib/inventory/inventory-model';
import { formatAdminInteger, toAsciiDigits, toPersianDigits } from '@/lib/presentation/formatters';

export type ProductInventoryAccess = Readonly<{
  warehouses: readonly AdminWarehouse[] | null;
  canWrite: boolean;
  dedicatedEnabled?: boolean;
}>;

function StockBalances({
  stock,
}: Readonly<{
  stock: Pick<AdminInventoryItem, 'onHand' | 'reserved' | 'available' | 'inventoryMode'>;
}>) {
  const composite = stock.inventoryMode === 'COMPONENTS';
  return (
    <dl className="grid grid-cols-3 gap-2 text-sm">
      {[
        [composite ? 'ظرفیت فیزیکی' : 'فیزیکی', stock.onHand],
        [composite ? 'اثر رزرو اجزا' : 'رزرو', stock.reserved],
        ['قابل فروش', stock.available],
      ].map(([label, amount]) => (
        <div key={label}>
          <dt className="text-xs text-[var(--admin-color-muted)]">{label}</dt>
          <dd className="font-bold">{formatAdminInteger(Number(amount))}</dd>
        </div>
      ))}
    </dl>
  );
}

const adjustmentErrors: Record<string, string> = {
  'Warehouse was not found.': 'انبار دیگر فعال یا در دسترس نیست.',
  'Product variant was not found.': 'این تنوع دیگر برای اصلاح موجودی در دسترس نیست.',
  'Stock cannot be reduced below zero.': 'موجودی فیزیکی نمی‌تواند منفی شود.',
  'On-hand stock cannot be lower than reserved stock.':
    'موجودی فیزیکی نمی‌تواند کمتر از رزرو باشد.',
  'Stock quantity exceeds the supported range.': 'موجودی نهایی خارج از بازهٔ مجاز است.',
  'Inventory changed while adjusting stock; reload and retry.':
    'موجودی تغییر کرده است. مقدار تازه را بازبینی کنید.',
  'Inventory was created concurrently; reload and retry the adjustment.':
    'موجودی هم‌زمان ثبت شده است. مقدار تازه را بازبینی کنید.',
  'Composite options derive stock from their components and cannot be adjusted directly.':
    'موجودی گزینهٔ ترکیبی از اجزای آن محاسبه می‌شود.',
};

function StockAdjustment({
  item,
  warehouseName,
  stale,
  reload,
  onSaved,
}: Readonly<{
  item: AdminInventoryItem;
  warehouseName: string;
  stale: boolean;
  reload: () => Promise<readonly AdminInventoryItem[] | null>;
  onSaved: () => void;
}>) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [review, setReview] = useState(item);
  const [change, setChange] = useState('');
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [conflict, setConflict] = useState(false);
  const [retryBody, setRetryBody] = useState<string>();
  const [pending, setPending] = useState(false);
  const submitting = useRef(false);
  const normalized = toAsciiDigits(change.trim()).replace('−', '-');
  const delta = /^[+-]?\d+$/u.test(normalized) ? Number(normalized) : NaN;
  const next = review.onHand + delta;
  const valid =
    Number.isSafeInteger(delta) && delta !== 0 && next >= review.reserved && next <= 2_147_483_647;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current || conflict) return;
    if (!retryBody && (!valid || !reason.trim())) {
      setError(
        !valid
          ? 'تغییر را با عدد صحیح غیرصفر وارد کنید. مقدار نهایی باید در بازهٔ مجاز و دست‌کم برابر رزرو باشد.'
          : 'دلیل اصلاح موجودی را وارد کنید.',
      );
      return;
    }
    const body =
      retryBody ??
      catalogCreationBody({
        warehouseId: review.warehouseId,
        variantId: review.variantId,
        onHandDelta: delta,
        reason: reason.trim(),
        expected: { onHand: review.onHand, reserved: review.reserved, updatedAt: review.updatedAt },
      });
    submitting.current = true;
    setPending(true);
    setError('');
    try {
      const response = await fetch('/api/inventory/stock/adjust', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body,
      });
      const payload = await response.json().catch(() => null);
      if (
        needsCatalogCreationRetry(response.status) ||
        (response.ok &&
          (payload?.variantId !== review.variantId || payload.warehouseId !== review.warehouseId))
      ) {
        throw new Error('نتیجهٔ ثبت مشخص نیست. همان درخواست را پیگیری کنید.');
      }
      setRetryBody(undefined);
      if (!response.ok) {
        const message = payload?.error?.message ?? payload?.message;
        setError(
          typeof message === 'string'
            ? (adjustmentErrors[message] ?? message)
            : 'اصلاح موجودی انجام نشد.',
        );
        setConflict(response.status === 409);
        return;
      }
      setOpen(false);
      onSaved();
      await reload();
    } catch {
      setRetryBody(body);
      setError('نتیجهٔ ثبت مشخص نیست. همان درخواست را پیگیری کنید.');
    } finally {
      setPending(false);
      submitting.current = false;
    }
  }

  async function reloadReview() {
    setPending(true);
    try {
      const rows = await reload();
      const fresh = rows?.find(({ variantId }) => variantId === item.variantId);
      if (
        !fresh ||
        !fresh.variantActive ||
        fresh.inventoryMode !== 'OWN' ||
        fresh.productStatus === 'ARCHIVED'
      ) {
        setError('موجودی قابل اصلاح این تنوع دریافت نشد. دوباره تلاش کنید.');
        return;
      }
      setReview(fresh);
      setConflict(false);
      setError('');
    } finally {
      setPending(false);
    }
  }

  return (
    <BottomSheet
      open={open}
      onOpenChange={(nextOpen) => {
        if (pending || retryBody) return;
        if (nextOpen) {
          setReview(item);
          setChange('');
          setReason('');
          setError('');
          setConflict(false);
        }
        setOpen(nextOpen);
      }}
    >
      <BottomSheetTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={stale}
          aria-label={`اصلاح موجودی ${item.sku}`}
        >
          اصلاح موجودی
        </Button>
      </BottomSheetTrigger>
      <BottomSheetContent
        title={
          <>
            اصلاح موجودی <bdi dir="ltr">{item.sku}</bdi>
          </>
        }
        description={warehouseName}
        hideClose={pending || Boolean(retryBody)}
        footer={
          <>
            <Button
              type="button"
              variant="outline"
              disabled={pending || Boolean(retryBody)}
              onClick={() => setOpen(false)}
            >
              انصراف
            </Button>
            {conflict ? (
              <Button type="button" loading={pending} onClick={() => void reloadReview()}>
                خواندن موجودی تازه
              </Button>
            ) : (
              <Button type="submit" form={id} loading={pending}>
                {retryBody ? 'پیگیری همان اصلاح' : 'ثبت اصلاح موجودی'}
              </Button>
            )}
          </>
        }
      >
        <form id={id} onSubmit={(event) => void submit(event)} className="space-y-4">
          <div className="space-y-2">
            <h3 className="text-sm font-bold">موجودی فعلی</h3>
            <StockBalances stock={review} />
          </div>
          {error ? <Alert tone="danger">{error}</Alert> : null}
          <FormField
            id={`${id}-delta`}
            label="تغییر تعداد"
            hint="عدد مثبت برای افزایش و عدد منفی برای کاهش"
          >
            {(props) => (
              <Input
                {...props}
                inputMode="text"
                dir="ltr"
                className="text-right"
                placeholder="مثلاً ۳ یا −۲"
                value={change}
                disabled={pending || Boolean(retryBody)}
                onChange={(event) => setChange(toPersianDigits(event.currentTarget.value))}
              />
            )}
          </FormField>
          <FormField id={`${id}-reason`} label="دلیل اصلاح" required>
            {(props) => (
              <Textarea
                {...props}
                rows={2}
                aria-required="true"
                maxLength={500}
                value={reason}
                disabled={pending || Boolean(retryBody)}
                onChange={(event) => setReason(event.currentTarget.value)}
              />
            )}
          </FormField>
          {valid ? (
            <div className="space-y-2 rounded-[var(--admin-radius-md)] border border-[var(--admin-color-border)] p-3">
              <h3 className="text-sm font-bold">موجودی پیشنهادی</h3>
              <StockBalances
                stock={{
                  onHand: next,
                  reserved: review.reserved,
                  available: next - review.reserved,
                }}
              />
            </div>
          ) : null}
        </form>
      </BottomSheetContent>
    </BottomSheet>
  );
}

export function ProductStockManager({
  productId,
  revision,
  warehouses,
  canWrite,
}: Readonly<{
  productId: string;
  revision: string;
}> &
  ProductInventoryAccess) {
  const warehouseInput = useId();
  const [selection, setSelection] = useState('');
  const warehouse =
    warehouses?.find(({ id }) => id === selection) ??
    warehouses?.find(({ isDefault, isActive }) => isDefault && isActive) ??
    warehouses?.find(({ isActive }) => isActive) ??
    warehouses?.[0];
  const warehouseId = warehouse?.id;
  const [result, setResult] = useState<{
    warehouseId: string;
    revision: string;
    rows: readonly AdminInventoryItem[] | null;
    failed: boolean;
  }>();
  const [success, setSuccess] = useState(false);
  const requestVersion = useRef(0);
  const load = useCallback(
    (signal?: AbortSignal) => {
      if (!warehouseId) return Promise.resolve(null);
      const version = ++requestVersion.current;
      const params = new URLSearchParams({ productId, warehouseId });
      return fetch(`/api/inventory/stock/catalog?${params}`, {
        signal,
        cache: 'no-store',
      })
        .then(async (response) =>
          response.ok ? parseInventoryCatalog(await response.json()) : null,
        )
        .catch(() => null)
        .then((rows) => {
          if (!signal?.aborted && version === requestVersion.current) {
            setResult((previous) => ({
              warehouseId,
              revision,
              rows:
                rows ??
                (previous?.warehouseId === warehouseId && previous.revision === revision
                  ? previous.rows
                  : null),
              failed: rows === null,
            }));
          }
          return rows;
        });
    },
    [productId, revision, warehouseId],
  );

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  const current =
    result?.warehouseId === warehouseId && result?.revision === revision ? result : undefined;
  const rows = current?.rows;
  return (
    <Card title="موجودی تنوع‌ها">
      {warehouses === null ? (
        <Alert tone="danger">انبارها دریافت نشدند. صفحه را تازه کنید.</Alert>
      ) : null}
      {warehouses?.length === 0 ? <p>انباری ثبت نشده است.</p> : null}
      {warehouse ? (
        <div className="space-y-3">
          <FormField id={warehouseInput} label="انبار" className="sm:max-w-sm">
            {(props) => (
              <Select
                {...props}
                value={warehouse.id}
                options={(warehouses ?? []).map(({ id, name, isDefault, isActive }) => ({
                  value: id,
                  label: `${name}${isDefault ? ' (پیش‌فرض)' : ''}${isActive ? '' : ' (غیرفعال)'}`,
                }))}
                onValueChange={(id) => {
                  setSelection(id);
                  setSuccess(false);
                }}
              />
            )}
          </FormField>
          {!warehouse.isDefault ? (
            <p className="text-sm text-[var(--admin-color-muted)]">
              خرید آنلاین از انبار پیش‌فرض رزرو می‌شود.
            </p>
          ) : null}
          {success ? <Alert tone="success">اصلاح موجودی ثبت شد.</Alert> : null}
          {rows === undefined ? <p role="status">در حال دریافت موجودی…</p> : null}
          {current?.failed ? (
            <Alert tone="danger">
              موجودی دریافت نشد.
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="ms-2"
                onClick={() => void load()}
              >
                دریافت دوباره
              </Button>
            </Alert>
          ) : null}
          {rows?.length === 0 ? <p>تنوعی برای نمایش موجودی ثبت نشده است.</p> : null}
          {rows?.length ? (
            <ul className="divide-y divide-[var(--admin-color-border)] rounded-[var(--admin-radius-md)] border border-[var(--admin-color-border)]">
              {rows.map((row) => (
                <li
                  key={`${warehouse.id}-${row.variantId}`}
                  className="grid items-center gap-3 p-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)_7rem]"
                >
                  <div className="min-w-0 break-words">
                    <strong className="text-sm">
                      <bdi dir="ltr">{row.sku}</bdi>
                    </strong>
                    {row.variantName || row.sizeLabel ? (
                      <p className="text-xs">
                        {[row.variantName, row.sizeLabel].filter(Boolean).join(' · ')}
                      </p>
                    ) : null}
                    {row.inventoryMode === 'COMPONENTS' ? (
                      <p className="text-xs">محاسبه از اجزا</p>
                    ) : !row.inventoryId ? (
                      <p className="text-xs">موجودی ثبت‌نشده</p>
                    ) : null}
                  </div>
                  <StockBalances stock={row} />
                  {canWrite &&
                  warehouse.isActive &&
                  row.variantActive &&
                  row.inventoryMode === 'OWN' &&
                  row.productStatus !== 'ARCHIVED' ? (
                    <StockAdjustment
                      item={row}
                      warehouseName={warehouse.name}
                      stale={Boolean(current?.failed)}
                      reload={load}
                      onSaved={() => setSuccess(true)}
                    />
                  ) : null}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
    </Card>
  );
}
