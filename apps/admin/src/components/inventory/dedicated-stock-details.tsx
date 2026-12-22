'use client';

import type { components } from '@hamidian/contracts';
import { useId, useRef, useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Input, Textarea } from '@/components/ui/form-control';
import { FormField } from '@/components/ui/form-field';
import { MoneyInput } from '@/components/ui/money-input';
import { Select } from '@/components/ui/select';
import {
  formatAdminDateTime,
  formatAdminInteger,
  toAsciiDigits,
} from '@/lib/presentation/formatters';
import {
  dispositionOptions,
  formatStockAmount,
  preferenceOptions,
  requestDedicated,
  useDedicatedData,
  type DedicatedLot,
  type DedicatedOperation,
  type DedicatedRow,
} from './dedicated-inventory-data';

type Schemas = components['schemas'];
type Editor = { operation: DedicatedOperation; lot?: DedicatedLot };
export const operationLabels: Record<Schemas['DedicatedStockOperation'], string> = {
  RECEIPT: 'ثبت ورود',
  COUNT: 'ثبت شمارش',
  CORRECTION: 'ثبت اصلاح',
  RESERVATION: 'رزرو سفارش',
  SALE: 'کسر قطعی پس از پرداخت',
  RELEASE: 'آزادسازی رزرو',
  CANCELLATION: 'برگشت موجودی لغوشده',
  RETURN: 'بازگشت فیزیکی مرجوعی',
  COST_REVALUE: 'هم‌ارزسازی بهای واحدهای مشابه',
};

export function DedicatedStockDetails({
  row,
  warehouseId,
  canWrite,
  onChanged,
}: {
  row: DedicatedRow;
  warehouseId: string;
  canWrite: boolean;
  onChanged: (message: string) => void;
}) {
  const [page, setPage] = useState(1);
  const [version, setVersion] = useState(0);
  const [editor, setEditor] = useState<Editor>();
  const [history, setHistory] = useState<string>();
  const [notice, setNotice] = useState('');
  const lotUrl =
    '/variants/' +
    row.variantId +
    '/lots?' +
    new URLSearchParams({ warehouseId, page: String(page) });
  const lots = useDedicatedData<Schemas['DedicatedLotsPageDto']>(lotUrl, version);

  function refresh() {
    setVersion((value) => value + 1);
  }

  function saved(detail: string) {
    if (editor?.operation === 'RECEIPT') setPage(1);
    setEditor(undefined);
    setNotice(detail);
    refresh();
    onChanged(detail);
  }

  return (
    <div className="space-y-4">
      <dl className="grid gap-2 rounded-lg bg-[var(--admin-color-surface-muted)] p-3 text-sm sm:grid-cols-2">
        <div>
          <dt>موجودی اختصاصی ثبت‌شده</dt>
          <dd className="font-semibold">
            {formatStockAmount(row.quantity)} عدد · {formatStockAmount(row.weightGrams, 'گرم')}
          </dd>
        </div>
        <div>
          <dt>موجودی چرخهٔ فعلی انبار</dt>
          <dd className="font-semibold">
            {formatStockAmount(row.existingOnHand)} عدد · {formatStockAmount(row.existingReserved)}{' '}
            رزرو
          </dd>
        </div>
      </dl>
      <p className="text-xs text-[var(--admin-color-muted)]">
        موجودی نگهداری‌شده برای سفارش رزرو نمی‌شود.
      </p>
      <PreferenceForm key={row.preference} row={row} canWrite={canWrite} onSaved={saved} />
      {notice && (
        <p role="status" className="text-sm">
          {notice}
        </p>
      )}
      {canWrite && row.canReceive && !editor && (
        <Button size="sm" onClick={() => setEditor({ operation: 'RECEIPT' })}>
          ثبت ورود اختصاصی
        </Button>
      )}
      {editor && (
        <StockMovementForm
          key={editor.operation + ':' + (editor.lot?.id ?? '')}
          variantId={row.variantId}
          warehouseId={warehouseId}
          editor={editor}
          canReceive={row.canReceive}
          onSaved={saved}
          onCancel={() => setEditor(undefined)}
        />
      )}
      {lots === undefined && <p role="status">در حال دریافت بخش‌های موجودی…</p>}
      {lots === null && (
        <p role="alert">
          خواندن بخش‌های موجودی ممکن نشد.{' '}
          <Button variant="outline" size="sm" onClick={refresh}>
            تلاش دوباره
          </Button>
        </p>
      )}
      {lots?.rows.length === 0 && <p>برای این تنوع در انبار انتخابی ورودی اختصاصی ثبت نشده است.</p>}
      {lots && lots.rows.length > 0 && (
        <ul className="space-y-2" aria-label="بخش‌های موجودی اختصاصی">
          {lots.rows.map((lot) => (
            <li
              key={lot.id}
              className="min-w-0 space-y-2 rounded-lg border border-[var(--admin-color-border)] p-3 text-sm"
            >
              <p className="font-semibold">
                {formatStockAmount(lot.quantity)} عدد · {formatStockAmount(lot.weightGrams, 'گرم')}{' '}
                · {lot.disposition === 'HELD' ? 'نگهداری' : 'آمادهٔ عرضه'}
                {lot.reserved > 0 && ' · ' + formatStockAmount(lot.reserved) + ' رزرو'}
              </p>
              <p>
                عیار{' '}
                {lot.purityPermille === null
                  ? 'نامشخص'
                  : formatStockAmount(lot.purityPermille, 'در هزار')}{' '}
                · بهای خرید {formatStockAmount(lot.purchaseCostToman, 'تومان')}
              </p>
              <p className="text-xs text-[var(--admin-color-muted)]">
                ورود {formatAdminDateTime(lot.createdAt)}
              </p>
              <div className="flex flex-wrap gap-2">
                {canWrite &&
                  !editor &&
                  (['COUNT', 'CORRECTION'] as const).map((operation) => (
                    <Button
                      variant="outline"
                      size="sm"
                      key={operation}
                      onClick={() => setEditor({ operation, lot })}
                    >
                      {operationLabels[operation]}
                    </Button>
                  ))}
                <Button
                  variant="outline"
                  size="sm"
                  aria-expanded={history === lot.id}
                  onClick={() => setHistory(history === lot.id ? undefined : lot.id)}
                >
                  سابقهٔ این بخش
                </Button>
              </div>
              {history === lot.id && (
                <LotHistory lotId={lot.id} warehouseId={warehouseId} revision={version} />
              )}
            </li>
          ))}
        </ul>
      )}
      {lots && (page > 1 || lots.total > lots.limit) && (
        <StockPages page={page} limit={lots.limit} total={lots.total} onChange={setPage} />
      )}
    </div>
  );
}

function StockMovementForm({
  warehouseId,
  variantId,
  editor,
  canReceive,
  onSaved,
  onCancel,
}: {
  warehouseId: string;
  variantId: string;
  editor: Editor;
  canReceive: boolean;
  onSaved: (message: string) => void;
  onCancel: () => void;
}) {
  const id = useId();
  const lot = editor.lot;
  const [disposition, setDisposition] = useState<WritableMovement['disposition']>(
    canReceive ? (lot?.disposition ?? 'AVAILABLE') : 'HELD',
  );
  const [quantity, setQuantity] = useState(String(lot?.quantity ?? ''));
  const [amount, setAmount] = useState(lot?.purchaseCostToman ?? '');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const previous = useRef<{ key: string; id: string } | null>(null);
  const saving = useRef(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving.current) return;
    const fields = new FormData(event.currentTarget);
    const field = (name: string) => String(fields.get(name) ?? '').trim();
    const count = toAsciiDigits(quantity).trim();
    const weightGrams = toAsciiDigits(field('weight')).replace('٫', '.');
    const purity = toAsciiDigits(field('purity'));
    const entered = toAsciiDigits(amount.trim());
    const purchaseCostToman = /^\d+$|^\d{1,3}(?:[٬,]\d{3})+$/.test(entered)
      ? entered.replace(/[٬,]/g, '').replace(/^0+(?=\d)/, '')
      : '';
    const reason = field('reason');
    if (
      !/^\d{1,10}$/.test(count) ||
      !/^(?:0|[1-9]\d{0,11})(?:\.\d{1,3})?$/.test(weightGrams) ||
      (purity && !/^\d{1,4}$/.test(purity)) ||
      (entered && !/^\d{1,15}$/.test(purchaseCostToman)) ||
      !reason
    ) {
      setError(
        'تعداد صحیح، وزن واقعی و دلیل گردش را وارد کنید. عیار و بهای خرید در صورت دسترسی ثبت می‌شوند.',
      );
      return;
    }
    const data: Omit<WritableMovement, 'id'> = {
      warehouseId,
      variantId,
      operation: editor.operation,
      quantity: Number(count),
      weightGrams,
      ...(purity && { purityPermille: Number(purity) }),
      ...(purchaseCostToman && { purchaseCostToman }),
      ...(lot && { lotId: lot.id, expectedVersion: lot.version }),
      disposition,
      reason,
    };
    const key = JSON.stringify(data);
    if (previous.current?.key !== key) previous.current = { key, id: crypto.randomUUID() };
    setError('');
    saving.current = true;
    setPending(true);
    try {
      await requestDedicated('/movements', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...data, id: previous.current.id }),
      });
      onSaved('گردش موجودی اختصاصی ثبت شد.');
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'ثبت گردش ممکن نشد.');
    } finally {
      saving.current = false;
      setPending(false);
    }
  }

  return (
    <form
      onSubmit={submit}
      className="space-y-3 rounded-lg border border-[var(--admin-color-border)] p-3"
    >
      <h3 className="font-bold">{operationLabels[editor.operation]}</h3>
      <p className="text-xs text-[var(--admin-color-muted)]">
        {lot
          ? 'مقادیر نهایی همین بخش از موجودی را وارد کنید.'
          : 'وزن و بهای کل واحدهای این ورود را وارد کنید.'}
      </p>
      <fieldset disabled={pending} className="grid gap-3 sm:grid-cols-2">
        <FormField id={id + '-count'} label="تعداد واقعی" required>
          {(control) => (
            <Input
              {...control}
              inputMode="numeric"
              required
              value={quantity}
              onChange={(event) => {
                if (toAsciiDigits(event.target.value) !== toAsciiDigits(quantity)) setAmount('');
                setQuantity(event.target.value);
              }}
            />
          )}
        </FormField>
        <FormField id={id + '-weight'} label="وزن واقعی کل (گرم)" required>
          {(control) => (
            <Input
              {...control}
              inputMode="decimal"
              name="weight"
              defaultValue={lot?.weightGrams}
              required
            />
          )}
        </FormField>
        <FormField id={id + '-purity'} label="عیار (در هزار)">
          {(control) => (
            <Input
              {...control}
              inputMode="numeric"
              name="purity"
              placeholder="مثلاً ۹۲۵"
              defaultValue={lot?.purityPermille ?? undefined}
            />
          )}
        </FormField>
        <FormField id={id + '-disposition'} label="وضعیت عرضه">
          {(control) => (
            <Select
              {...control}
              value={disposition}
              onValueChange={(value) => setDisposition(value as WritableMovement['disposition'])}
              options={
                canReceive
                  ? dispositionOptions
                  : dispositionOptions.filter(({ value }) => value === 'HELD')
              }
            />
          )}
        </FormField>
        <FormField
          id={id + '-cost'}
          label="بهای خرید کل (تومان)"
          hint="خالی به معنی بهای نامشخص است."
        >
          {(control) => (
            <MoneyInput
              {...control}
              name="cost"
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
              wholeToman
            />
          )}
        </FormField>
        <FormField id={id + '-reason'} label="دلیل ثبت" required>
          {(control) => <Textarea {...control} name="reason" required maxLength={500} rows={2} />}
        </FormField>
      </fieldset>
      {error && (
        <p role="alert" className="text-sm text-[var(--admin-color-danger)]">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={pending}>
          {pending ? 'در حال ثبت…' : 'تأیید ' + operationLabels[editor.operation]}
        </Button>
        <Button type="button" variant="outline" disabled={pending} onClick={onCancel}>
          انصراف
        </Button>
      </div>
    </form>
  );
}

type WritableMovement = Schemas['RecordDedicatedMovementDto'];

function PreferenceForm({
  row,
  canWrite,
  onSaved,
}: {
  row: DedicatedRow;
  canWrite: boolean;
  onSaved: (message: string) => void;
}) {
  const id = useId();
  const [preference, setPreference] = useState(row.preference);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  if (!canWrite)
    return (
      <p className="text-sm">
        منبع پیش‌فرض {preferenceOptions.find(({ value }) => value === row.preference)?.label}
      </p>
    );

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || row.preference === preference) return;
    setPending(true);
    setError('');
    try {
      await requestDedicated('/variants/' + row.variantId + '/preference', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ preference, expectedPreference: row.preference }),
      });
      onSaved('منبع پیش‌فرض ثبت شد.');
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'ثبت منبع ممکن نشد.');
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-2">
      <div className="flex flex-wrap items-end gap-2">
        <FormField id={id} label="منبع پیش‌فرض تأمین">
          {(control) => (
            <Select
              {...control}
              value={preference}
              disabled={pending}
              options={preferenceOptions}
              onValueChange={(value) => setPreference(value as DedicatedRow['preference'])}
            />
          )}
        </FormField>
        <Button
          size="sm"
          variant="outline"
          type="submit"
          disabled={pending || preference === row.preference}
        >
          ذخیرهٔ منبع
        </Button>
      </div>
      {error && <p role="alert">{error}</p>}
    </form>
  );
}

function LotHistory({
  lotId,
  warehouseId,
  revision,
}: {
  lotId: string;
  warehouseId: string;
  revision: number;
}) {
  const [page, setPage] = useState(1);
  const data = useDedicatedData<Schemas['DedicatedMovementsPageDto']>(
    '/lots/' + lotId + '/movements?' + new URLSearchParams({ warehouseId, page: String(page) }),
    revision,
  );
  if (data === undefined) return <p role="status">در حال دریافت سابقه…</p>;
  if (data === null) return <p role="alert">دریافت سابقه ممکن نشد.</p>;
  return (
    <div className="space-y-2">
      <ol className="space-y-2">
        {data.rows.map((movement) => (
          <li
            key={movement.id}
            className="break-words rounded-lg bg-[var(--admin-color-surface-muted)] p-2"
          >
            <p className="font-semibold">
              {operationLabels[movement.operation]} · {formatAdminDateTime(movement.recordedAt)}
            </p>
            <p>{movement.reason}</p>
            <p>
              تعداد {formatStockAmount(movement.before?.quantity ?? 0)} به{' '}
              {formatStockAmount(movement.after.quantity)} · وزن نهایی{' '}
              {formatStockAmount(movement.after.weightGrams, 'گرم')} · بها{' '}
              {formatStockAmount(movement.after.purchaseCostToman, 'تومان')}
            </p>
          </li>
        ))}
      </ol>
      {data.total > data.limit && (
        <StockPages page={page} limit={data.limit} total={data.total} onChange={setPage} />
      )}
    </div>
  );
}

export function StockPages({
  page,
  limit,
  total,
  onChange,
}: {
  page: number;
  limit: number;
  total: number;
  onChange: (page: number) => void;
}) {
  return (
    <nav aria-label="صفحه‌بندی موجودی" className="flex flex-wrap items-center gap-2">
      <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => onChange(page - 1)}>
        صفحهٔ قبل
      </Button>
      <span className="text-sm">صفحهٔ {formatAdminInteger(page)}</span>
      <Button
        variant="outline"
        size="sm"
        disabled={page * limit >= total}
        onClick={() => onChange(page + 1)}
      >
        صفحهٔ بعد
      </Button>
    </nav>
  );
}
