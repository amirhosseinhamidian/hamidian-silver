'use client';

import type { components } from '@hamidian/contracts';
import Image from 'next/image';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button, ButtonLink } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Input } from '@/components/ui/form-control';
import { FormField } from '@/components/ui/form-field';
import { ResponsiveDataView } from '@/components/ui/responsive-data-view';
import { Select } from '@/components/ui/select';
import type { AdminWarehouse } from '@/lib/inventory/inventory-model';
import { DedicatedStockDetails, StockPages } from './dedicated-stock-details';
import {
  dedicatedStockChangeChannel,
  formatStockAmount,
  preferenceOptions,
  useDedicatedData,
  type DedicatedRow,
} from './dedicated-inventory-data';

type StockPage = components['schemas']['DedicatedStockPageDto'];

export function DedicatedInventoryView({
  productId,
  warehouses,
  canWrite,
  canEditCatalog = false,
  revision = '',
  categories = [],
}: {
  productId?: string;
  warehouses: readonly AdminWarehouse[] | null;
  canWrite: boolean;
  canEditCatalog?: boolean;
  revision?: string;
  categories?: readonly { value: string; label: string }[];
}) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement | null>(null);
  const [warehouseId, setWarehouse] = useState('');
  const warehouse =
    warehouses?.find((row) => row.id === warehouseId) ??
    warehouses?.find((row) => row.isDefault && row.isActive) ??
    warehouses?.find((row) => row.isActive) ??
    warehouses?.[0];
  const [scope, setScope] = useState(productId ? 'all' : 'registered');
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('all');
  const [stockStatus, setStockStatus] = useState('all');
  const [page, setPage] = useState(1);
  const [version, setVersion] = useState(0);
  const [selected, setSelected] = useState<DedicatedRow>();
  const [notice, setNotice] = useState('');
  const params = new URLSearchParams({
    warehouseId: warehouse?.id ?? '',
    page: String(page),
    scope,
    ...(productId ? { productId } : {}),
    ...(search ? { q: search } : {}),
    ...(category !== 'all' ? { categoryId: category } : {}),
    ...(stockStatus !== 'all' ? { stockStatus } : {}),
  });
  const data = useDedicatedData<StockPage>(
    warehouse ? '?' + params : null,
    revision + ':' + version,
  );

  useEffect(() => {
    const refresh = () => setVersion((value) => value + 1);
    const channel = new BroadcastChannel(dedicatedStockChangeChannel);
    channel.addEventListener('message', refresh);
    window.addEventListener('focus', refresh);
    return () => {
      channel.close();
      window.removeEventListener('focus', refresh);
    };
  }, []);

  function changed(message: string) {
    setVersion((value) => value + 1);
    setNotice(message);
    const channel = new BroadcastChannel(dedicatedStockChangeChannel);
    channel.postMessage('changed');
    channel.close();
  }

  function applySearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const term = String(new FormData(event.currentTarget).get('search') ?? '').trim();
    setSearch(term);
    setScope(term ? 'all' : productId ? 'all' : 'registered');
    setPage(1);
  }

  const details = (row: DedicatedRow) => (
    <Button
      type="button"
      variant="outline"
      size="sm"
      onClick={(event) => {
        trigger.current = event.currentTarget;
        setSelected(row);
      }}
      aria-label={'مدیریت موجودی ' + row.sku}
    >
      مدیریت موجودی
    </Button>
  );

  return (
    <Card
      title={productId ? 'موجودی اختصاصی گالری' : 'تنوع‌های کاتالوگ'}
      description="تعداد و وزن واقعی گالری به تفکیک انبار. منبع پیش‌فرض تأمین برای هر تنوع قابل تنظیم است."
      className={productId ? 'mt-6' : undefined}
    >
      {warehouses === null && (
        <Alert tone="danger">فهرست انبارها دریافت نشد. صفحه را دوباره بارگذاری کنید.</Alert>
      )}
      {warehouses?.length === 0 && (
        <Alert tone="warning">برای ثبت موجودی ابتدا یک انبار تعریف کنید.</Alert>
      )}
      {warehouse && (
        <div className="space-y-4">
          <div className="grid items-end gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
            <FormField id={id + '-warehouse'} label="انبار موجودی اختصاصی">
              {(control) => (
                <Select
                  {...control}
                  value={warehouse.id}
                  onValueChange={(next) => {
                    setWarehouse(next);
                    setPage(1);
                    setNotice('');
                  }}
                  options={(warehouses ?? []).map((row) => ({
                    value: row.id,
                    label: row.name + (row.isActive ? '' : ' (غیرفعال)'),
                  }))}
                />
              )}
            </FormField>
            {!productId && (
              <form onSubmit={applySearch} className="flex flex-wrap items-end gap-2">
                <div className="min-w-0 grow">
                  <FormField id={id + '-search'} label="جست‌وجوی محصول یا SKU">
                    {(control) => (
                      <Input {...control} name="search" type="search" maxLength={120} />
                    )}
                  </FormField>
                </div>
                <Button type="submit" variant="outline">
                  جست‌وجو
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    setScope(scope === 'all' ? 'registered' : 'all');
                    setPage(1);
                    setCategory('all');
                    setStockStatus('all');
                  }}
                >
                  {scope === 'all' ? 'موجودی ثبت‌شده' : 'افزودن از کاتالوگ'}
                </Button>
              </form>
            )}
          </div>
          {!productId && (
            <div className="grid gap-3 sm:grid-cols-2">
              <FormField id={id + '-stock-status'} label="وضعیت موجودی">
                {(control) => (
                  <Select
                    {...control}
                    value={stockStatus}
                    onValueChange={(value) => {
                      setStockStatus(value);
                      setPage(1);
                    }}
                    options={[
                      { value: 'all', label: 'همهٔ وضعیت‌ها' },
                      { value: 'AVAILABLE', label: 'قابل عرضه' },
                      { value: 'HELD', label: 'نگهداری' },
                      { value: 'RESERVED', label: 'دارای رزرو' },
                    ]}
                  />
                )}
              </FormField>
              {categories.length > 0 && (
                <FormField id={id + '-category'} label="دسته‌بندی مستقیم">
                  {(control) => (
                    <Select
                      {...control}
                      value={category}
                      onValueChange={(value) => {
                        setCategory(value);
                        setPage(1);
                      }}
                      options={[{ value: 'all', label: 'همهٔ دسته‌ها' }, ...categories]}
                    />
                  )}
                </FormField>
              )}
            </div>
          )}
          {notice && (
            <p role="status" className="text-sm">
              {notice}
            </p>
          )}
          <ResponsiveDataView
            rows={data?.rows ?? []}
            getRowKey={(row) => row.variantId}
            compact
            caption="موجودی اختصاصی به تفکیک تنوع"
            mobileLabel="موجودی تنوع‌ها"
            loading={data === undefined}
            error={
              data === null
                ? {
                    description: 'خواندن موجودی اختصاصی ممکن نشد.',
                    action: (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => setVersion((value) => value + 1)}
                      >
                        تلاش دوباره
                      </Button>
                    ),
                  }
                : undefined
            }
            emptyTitle={scope === 'registered' ? 'موجودی اختصاصی ثبت نشده است' : 'تنوعی پیدا نشد'}
            emptyDescription={
              scope === 'registered'
                ? 'برای ثبت ورود، تنوعی از کاتالوگ انتخاب کنید.'
                : 'نام یا SKU را بررسی کنید. کالاهای ترکیبی از اجزای خود موجودی می‌گیرند.'
            }
            columns={[
              {
                id: 'variant',
                header: 'محصول و تنوع',
                cell: (row) => <VariantName row={row} productLink={canEditCatalog && !productId} />,
              },
              {
                id: 'count',
                header: 'تعداد اختصاصی',
                cell: (row) => formatStockAmount(row.quantity),
              },
              {
                id: 'reserved',
                header: 'رزرو اختصاصی',
                cell: (row) => formatStockAmount(row.dedicatedReservedQuantity),
              },
              {
                id: 'availability',
                header: 'آمادهٔ عرضه / نگهداری',
                cell: (row) =>
                  formatStockAmount(row.availableQuantity) +
                  ' / ' +
                  formatStockAmount(row.heldQuantity),
              },
              {
                id: 'weight',
                header: 'وزن واقعی',
                cell: (row) => formatStockAmount(row.weightGrams, 'گرم'),
              },
              {
                id: 'cost',
                header: 'بهای خرید',
                cell: (row) => formatStockAmount(row.purchaseCostToman, 'تومان'),
              },
              {
                id: 'source',
                header: 'منبع پیش‌فرض',
                cell: (row) =>
                  preferenceOptions.find(({ value }) => value === row.preference)?.label,
              },
              { id: 'actions', header: 'عملیات', cell: details },
            ]}
            renderMobileCard={(row) => (
              <article className="space-y-2 rounded-lg border border-[var(--admin-color-border)] p-3 text-sm">
                <VariantName row={row} productLink={canEditCatalog && !productId} />
                <p>
                  تعداد {formatStockAmount(row.quantity)} ·{' '}
                  {formatStockAmount(row.weightGrams, 'گرم')}
                </p>
                <p>
                  رزرو {formatStockAmount(row.dedicatedReservedQuantity)} · آمادهٔ عرضه{' '}
                  {formatStockAmount(row.availableQuantity)} · نگهداری{' '}
                  {formatStockAmount(row.heldQuantity)}
                </p>
                <p>بهای خرید {formatStockAmount(row.purchaseCostToman, 'تومان')}</p>
                {details(row)}
              </article>
            )}
          />
          {data && (page > 1 || data.total > data.limit) && (
            <StockPages page={page} limit={data.limit} total={data.total} onChange={setPage} />
          )}
          <Dialog
            open={Boolean(selected)}
            onOpenChange={(open) => {
              if (!open) setSelected(undefined);
            }}
          >
            <DialogContent
              size="lg"
              title="مدیریت موجودی اختصاصی"
              onCloseAutoFocus={(event) => {
                if (trigger.current?.isConnected) {
                  event.preventDefault();
                  trigger.current.focus();
                }
              }}
              description={
                selected &&
                selected.productName + ' · ' + selected.variantLabel + ' · ' + warehouse.name
              }
            >
              {selected && (
                <DedicatedStockDetails
                  row={data?.rows.find((row) => row.variantId === selected.variantId) ?? selected}
                  warehouseId={warehouse.id}
                  canWrite={canWrite && warehouse.isActive}
                  onChanged={changed}
                />
              )}
            </DialogContent>
          </Dialog>
        </div>
      )}
    </Card>
  );
}

function VariantName({ row, productLink }: { row: DedicatedRow; productLink: boolean }) {
  return (
    <div className="flex items-center gap-2">
      {row.thumbnailUrl && (
        <Image
          src={row.thumbnailUrl}
          alt=""
          width={40}
          height={40}
          unoptimized
          className="size-10 shrink-0 rounded-md object-cover"
        />
      )}
      <div className="min-w-0 [overflow-wrap:anywhere]">
        {productLink ? (
          <ButtonLink
            size="sm"
            variant="ghost"
            className="inline px-0 text-start"
            href={'/products/' + row.productId + '/edit#product-dedicated-stock'}
          >
            {row.productName}
          </ButtonLink>
        ) : (
          <p className="font-bold">{row.productName}</p>
        )}
        <p className="text-xs">
          {row.variantLabel !== row.sku && row.variantLabel + ' · '}
          <bdi>{row.sku}</bdi>
        </p>
      </div>
    </div>
  );
}
