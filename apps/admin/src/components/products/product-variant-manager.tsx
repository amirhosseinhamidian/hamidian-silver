'use client';

import { DedicatedInventoryView } from '@/components/inventory/dedicated-inventory-view';
import { useRouter } from 'next/navigation';
import { type FormEvent, type InputEvent, useId, useRef, useState } from 'react';

import { SavedVariantBatch } from '@/components/products/saved-variant-batch';
import {
  parseInitialStockQuantity,
  ProductInitialStockFields,
} from '@/components/products/product-initial-stock-fields';
import {
  ProductStockManager,
  type ProductInventoryAccess,
} from '@/components/products/product-stock-manager';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { BottomSheet, BottomSheetContent, BottomSheetTrigger } from '@/components/ui/bottom-sheet';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import type { DataTableColumn } from '@/components/ui/data-table';
import { Input } from '@/components/ui/form-control';
import { FormField } from '@/components/ui/form-field';
import { MoneyInput } from '@/components/ui/money-input';
import { MobileDataCard } from '@/components/ui/mobile-data-card';
import { ResponsiveDataView } from '@/components/ui/responsive-data-view';
import { Select } from '@/components/ui/select';
import {
  catalogCreationBody,
  loadSkuSuggestions,
  needsCatalogCreationRetry,
} from '@/lib/catalog/catalog-creation-request';
import type {
  AdminProduct,
  AdminProductVariant,
  CatalogSize,
  CatalogSizeGroup,
  VariantInventoryMode,
} from '@/lib/catalog/catalog-model';
import {
  formatAdminInteger,
  formatAdminToman,
  toAsciiDigits,
  toPersianDigits,
} from '@/lib/presentation/formatters';

type ProductVariantManagerProps = Readonly<{
  product: AdminProduct;
  sizes: readonly CatalogSize[];
  inventory?: ProductInventoryAccess;
}>;

function apiError(payload: unknown): string {
  const translations: Record<string, string> = {
    'A published product must keep at least one active variant.':
      'محصول منتشرشده باید حداقل یک تنوع فعال داشته باشد.',
    'A size used by active variants cannot be deactivated.':
      'سایزی که در تنوع فعال استفاده شده قابل غیرفعال‌سازی نیست.',
    'A size with this code already exists.': 'سایزی با این کد از قبل ثبت شده است.',
    'SKU or product size is already assigned to another variant.':
      'این SKU یا سایز قبلاً به تنوع دیگری از محصول اختصاص داده شده است.',
    'Size was not found or is inactive.': 'سایز انتخاب‌شده پیدا نشد یا غیرفعال است.',
    'Product variant was not found.': 'تنوع محصول پیدا نشد.',
    'Product was not found.': 'محصول پیدا نشد.',
    'Enable composite purchase mode before adding a composite option.':
      'ابتدا مدل فروش محصول را روی «انتخاب ترکیب» قرار دهید.',
    'Composite options require at least one component.':
      'برای گزینه ترکیبی حداقل یک جزء انتخاب کنید.',
    'Every composite component must be an active variant of the same product.':
      'همه اجزای ترکیب باید تنوع فعال همین محصول باشند.',
    'Nested composite options are not supported.':
      'یک گزینه ترکیبی نمی‌تواند جزء گزینه ترکیبی دیگری باشد.',
    'A variant used by an order cannot change its inventory recipe.':
      'ترکیب تنوعی که در سفارش استفاده شده قابل تغییر نیست.',
    'Clear direct stock before converting a variant to a composite option.':
      'پیش از تبدیل این تنوع به گزینه ترکیبی، موجودی مستقیم آن را صفر کنید.',
  };
  if (typeof payload === 'object' && payload !== null) {
    const value = payload as Record<string, unknown>;
    if (typeof value.message === 'string') return translations[value.message] ?? value.message;
    if (Array.isArray(value.message)) return value.message.join('، ');
    const nested = value.error as Record<string, unknown> | undefined;
    if (typeof nested?.message === 'string') return translations[nested.message] ?? nested.message;
  }
  return 'عملیات انجام نشد. اطلاعات را بررسی و دوباره تلاش کنید.';
}

function optionalNumber(formData: FormData, name: string): number | null | undefined {
  const normalized = toAsciiDigits(String(formData.get(name) ?? ''))
    .replace(/[٬,\s]/g, '')
    .replace('٫', '.');
  if (!normalized) return null;
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function localizeNumberInput(event: InputEvent<HTMLInputElement>) {
  event.currentTarget.value = toPersianDigits(toAsciiDigits(event.currentTarget.value));
}

function formatWeight(value: number | null): string {
  if (value === null) return 'ثبت نشده';
  return `${toPersianDigits(value.toLocaleString('en-US', { maximumFractionDigits: 3 }))} گرم`;
}

function statusBadge(active: boolean) {
  return (
    <Badge tone={active ? 'success' : 'neutral'} dot>
      {active ? 'فعال' : 'غیرفعال'}
    </Badge>
  );
}

type VariantFormProps = Readonly<{
  formId: string;
  product: AdminProduct;
  sizes: readonly CatalogSize[];
  variant?: AdminProductVariant;
  inventory?: ProductInventoryAccess;
  stockDisabled?: boolean;
  onSaved: () => void;
  onPendingChange: (pending: boolean) => void;
  onRetryChange?: (retry: boolean) => void;
}>;

function VariantForm({
  formId,
  product,
  sizes,
  variant,
  inventory,
  stockDisabled = false,
  onSaved,
  onPendingChange,
  onRetryChange,
}: VariantFormProps) {
  const router = useRouter();
  const [reviewedChange, setReviewedChange] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [inventoryMode, setInventoryMode] = useState<VariantInventoryMode>(
    variant?.inventoryMode ?? 'OWN',
  );
  const [components, setComponents] = useState<
    ReadonlyArray<Readonly<{ variantId: string; quantity: string }>>
  >(() =>
    (variant?.components ?? []).map((component) => ({
      variantId: component.variantId,
      quantity: String(component.quantity),
    })),
  );

  const [skuSuggestion, setSkuSuggestion] = useState('');
  const [suggestingSku, setSuggestingSku] = useState(false);
  const [skuError, setSkuError] = useState('');
  const [stockQuantity, setStockQuantity] = useState('');
  const [stockWarehouseId, setStockWarehouseId] = useState('');
  const [stockError, setStockError] = useState<{ quantity?: string; warehouse?: string }>({});
  const activeWarehouses = inventory?.canWrite
    ? (inventory.warehouses?.filter(({ isActive }) => isActive) ?? [])
    : [];
  const stockWarehouse =
    activeWarehouses.find(({ id }) => id === stockWarehouseId) ??
    activeWarehouses.find(({ isDefault }) => isDefault);
  const createAttempt = useRef<string | null>(null);
  const saving = useRef(false);

  async function previewSku() {
    setSuggestingSku(true);
    setSkuError('');
    try {
      const [code] = await loadSkuSuggestions(1);
      setSkuSuggestion(code);
    } catch (caught) {
      setSkuError(caught instanceof Error ? caught.message : 'پیش‌نمایش SKU دریافت نشد.');
    } finally {
      setSuggestingSku(false);
    }
  }

  async function persist(body: string) {
    if (saving.current) return;
    saving.current = true;
    const endpoint = variant
      ? `/api/catalog/products/${product.id}/variants/${variant.id}`
      : `/api/catalog/products/${product.id}/variants`;
    setError(null);
    setSkuError('');
    onPendingChange(true);
    try {
      const response = await fetch(endpoint, {
        method: variant ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body,
      });
      const responsePayload = (await response.json().catch(() => null)) as { id?: unknown } | null;
      if (!response.ok) {
        if (!variant && !needsCatalogCreationRetry(response.status)) createAttempt.current = null;
        const message = apiError(responsePayload);
        if (message.startsWith('SKU «')) setSkuError(message);
        throw new Error(message);
      }
      if (!variant && typeof responsePayload?.id !== 'string') {
        throw new Error('شناسهٔ تنوع از پاسخ ثبت دریافت نشد.');
      }
      createAttempt.current = null;
      onRetryChange?.(false);
      onSaved();
      router.refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : apiError(null));
      onRetryChange?.(Boolean(createAttempt.current));
    } finally {
      saving.current = false;
      onPendingChange(false);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving.current) return;
    if (createAttempt.current) {
      await persist(createAttempt.current);
      return;
    }
    const formData = new FormData(event.currentTarget);
    const sku = String(formData.get('sku') ?? '').trim();
    const name = String(formData.get('name') ?? '').trim();
    const selectedSizeId = String(formData.get('sizeId') ?? 'none');
    const weightGrams = optionalNumber(formData, 'weightGrams');
    const lengthMm = optionalNumber(formData, 'lengthMm');
    const salePriceToman = optionalNumber(formData, 'salePriceToman');
    const compareAtPriceToman = optionalNumber(formData, 'compareAtPriceToman');

    if (variant && !sku) return setSkuError('SKU الزامی است.');
    if (weightGrams === undefined || (weightGrams !== null && weightGrams < 0)) {
      return setError('وزن باید یک عدد مثبت با حداکثر سه رقم اعشار باشد.');
    }
    if (
      lengthMm === undefined ||
      (lengthMm !== null && (!Number.isInteger(lengthMm) || lengthMm < 1 || lengthMm > 100000))
    ) {
      return setError('طول تنوع باید عدد صحیح مثبت به میلی‌متر باشد.');
    }
    if (product.sizeMode === 'SIZED' && selectedSizeId === 'none') {
      return setError('برای این محصول انتخاب سایز الزامی است.');
    }
    if (salePriceToman === undefined || compareAtPriceToman === undefined) {
      return setError('قیمت‌ها باید فقط شامل عدد باشند.');
    }
    const effectiveSalePrice = salePriceToman ?? product.salePriceToman;
    const effectiveComparePrice = compareAtPriceToman ?? product.compareAtPriceToman;
    if (effectiveSalePrice === null) {
      return setError('قیمت فروش مستقل تنوع یا قیمت پیش‌فرض محصول الزامی است.');
    }
    if (effectiveComparePrice !== null && effectiveComparePrice <= effectiveSalePrice) {
      return setError('قیمت قبل از تخفیف تنوع باید بیشتر از قیمت فروش آن باشد.');
    }
    const normalizedComponents = components.map((component) => ({
      componentSku:
        product.variants.find((candidate) => candidate.id === component.variantId)?.sku ?? '',
      quantity: Number(toAsciiDigits(component.quantity)),
    }));
    if (inventoryMode === 'COMPONENTS' && normalizedComponents.length === 0) {
      return setError('برای گزینه ترکیبی حداقل یک جزء انتخاب کنید.');
    }
    if (
      normalizedComponents.some(
        (component) =>
          !component.componentSku ||
          !Number.isSafeInteger(component.quantity) ||
          component.quantity < 1,
      )
    ) {
      return setError('تعداد مصرف هر جزء باید یک عدد صحیح و حداقل یک باشد.');
    }

    const isActive = formData.get('isActive') === 'on';
    const currentRecipe =
      variant?.components.map(({ sku: componentSku, quantity }) => ({ componentSku, quantity })) ??
      [];
    const recipeKey = (recipe: typeof currentRecipe) =>
      JSON.stringify([...recipe].sort((a, b) => a.componentSku.localeCompare(b.componentSku)));
    const recipeChanged =
      !variant ||
      inventoryMode !== variant.inventoryMode ||
      recipeKey(normalizedComponents) !== recipeKey(currentRecipe);
    const riskyChange =
      variant &&
      (variant.sku !== sku ||
        recipeChanged ||
        (variant.active && !isActive) ||
        (product.sizeMode === 'SIZED' && selectedSizeId !== variant.size?.id));
    const reviewKey = JSON.stringify([
      sku,
      selectedSizeId,
      isActive,
      inventoryMode,
      recipeKey(normalizedComponents),
    ]);
    if (riskyChange && reviewedChange !== reviewKey) {
      setReviewedChange(reviewKey);
      setError(null);
      return;
    }
    const payload: Record<string, unknown> = {
      ...(sku ? { sku } : skuSuggestion ? { skuSuggestion } : {}),
      isActive,
      ...(recipeChanged
        ? { inventoryMode, components: inventoryMode === 'COMPONENTS' ? normalizedComponents : [] }
        : {}),
      ...(product.sizeMode === 'SIZED'
        ? { sizeId: selectedSizeId }
        : variant
          ? { sizeId: null }
          : {}),
    };
    if (!variant && inventoryMode === 'OWN') {
      const quantity = parseInitialStockQuantity(stockQuantity);
      const errors: typeof stockError = {};
      if (quantity === null) errors.quantity = 'تعداد باید عدد صحیح از ۰ تا ۲٬۱۴۷٬۴۸۳٬۶۴۷ باشد.';
      if (quantity === undefined && product.status === 'ACTIVE') {
        errors.quantity =
          'برای تنوع مستقل محصول منتشرشده، موجودی اولیه را مشخص کنید. صفر مجاز است.';
      }
      if (quantity != null && !stockWarehouse) errors.warehouse = 'یک انبار فعال انتخاب کنید.';
      setStockError(errors);
      if (errors.quantity || errors.warehouse) {
        if (!activeWarehouses.length)
          setError(
            'برای افزودن تنوع مستقل به محصول منتشرشده، موجودی اولیه باید در یک انبار فعال و با مجوز انبار ثبت شود.',
          );
        return;
      }
      if (quantity != null && stockWarehouse) {
        payload.initialInventory = { quantity, warehouseId: stockWarehouse.id };
      }
    }
    if (name) payload.name = name;
    else if (variant) payload.name = null;
    if (weightGrams !== null) payload.weightGrams = weightGrams;
    else if (variant) payload.weightGrams = null;
    if (lengthMm !== null) payload.lengthMm = lengthMm;
    else if (variant?.lengthMm != null) payload.lengthMm = null;
    if (salePriceToman !== null) payload.salePriceToman = salePriceToman;
    else if (variant) payload.salePriceToman = null;
    if (compareAtPriceToman !== null) payload.compareAtPriceToman = compareAtPriceToman;
    else if (variant) payload.compareAtPriceToman = null;
    const body = variant ? JSON.stringify(payload) : catalogCreationBody(payload);
    if (!variant) createAttempt.current = body;
    await persist(body);
  }

  const sizeOptions = sizes
    .filter(
      (size) =>
        size.groupId === product.sizeGroup?.id && (size.active || size.id === variant?.size?.id),
    )
    .map((size) => ({
      value: size.id,
      label: `${size.label} — ${toPersianDigits(size.code)}`,
      disabled: !size.active,
    }));

  return (
    <form id={formId} onSubmit={(event) => void submit(event)} className="space-y-4">
      {error ? (
        <Alert tone="danger" title="ذخیره تنوع ناموفق بود">
          {error}
        </Alert>
      ) : null}

      {reviewedChange ? (
        <Alert tone="warning">
          تغییر SKU، سایز، وضعیت یا اجزای تنوع را بازبینی کنید. برای تأیید، دوباره «ذخیره تغییرات»
          را بزنید.
        </Alert>
      ) : null}

      <FormField
        id={`${formId}-sku`}
        label="SKU"
        required={Boolean(variant)}
        hint={
          !variant ? (
            skuSuggestion ? (
              <>
                پیشنهاد <bdi dir="ltr">{skuSuggestion}</bdi> · تخصیص نهایی هنگام ثبت
              </>
            ) : (
              'خالی برای تولید خودکار'
            )
          ) : undefined
        }
        error={skuError}
      >
        {(props) => (
          <Input
            {...props}
            name="sku"
            defaultValue={variant?.sku}
            placeholder={variant ? 'مثلاً RING-052' : skuSuggestion || 'تولید خودکار'}
            dir="ltr"
            maxLength={100}
            required={Boolean(variant)}
          />
        )}
      </FormField>
      {!variant ? (
        <Button
          type="button"
          size="sm"
          variant="outline"
          loading={suggestingSku}
          onClick={() => void previewSku()}
        >
          پیش‌نمایش SKU خودکار
        </Button>
      ) : null}

      <FormField id={`${formId}-name`} label="نام تنوع">
        {(props) => (
          <Input
            {...props}
            name="name"
            defaultValue={variant?.name ?? ''}
            placeholder="مثلاً انگشتر سایز ۵۲"
            maxLength={150}
          />
        )}
      </FormField>
      {product.purchaseMode === 'COMPOSITE' ? (
        <>
          <FormField
            id={`${formId}-inventory-mode`}
            label="نوع موجودی"
            hint="گزینه ترکیبی موجودی مستقل ندارد و از موجودی اجزای آن استفاده می‌کند."
          >
            {(props) => (
              <Select
                {...props}
                value={inventoryMode}
                onValueChange={(value) => {
                  const nextMode = value as VariantInventoryMode;
                  setInventoryMode(nextMode);
                  if (nextMode === 'OWN') setComponents([]);
                }}
                options={[
                  { value: 'OWN', label: 'جزء مستقل با موجودی مستقیم' },
                  { value: 'COMPONENTS', label: 'گزینه ترکیبی از اجزا' },
                ]}
              />
            )}
          </FormField>
          {inventoryMode === 'COMPONENTS' ? (
            <fieldset className="rounded-[var(--admin-radius-md)] border border-[var(--admin-color-border)] p-3">
              <legend className="px-1 text-sm font-bold">اجزای مصرفی</legend>
              <p className="mb-3 text-xs leading-6 text-[var(--admin-color-muted)]">
                با فروش یک عدد از این گزینه، تعداد مشخص‌شده از هر جزء کسر می‌شود.
              </p>
              <div className="space-y-3">
                {product.variants
                  .filter(
                    (candidate) =>
                      candidate.id !== variant?.id && candidate.inventoryMode === 'OWN',
                  )
                  .map((candidate) => {
                    const component = components.find((item) => item.variantId === candidate.id);
                    return (
                      <div
                        key={candidate.id}
                        className="grid items-center gap-3 sm:grid-cols-[minmax(0,1fr)_8rem]"
                      >
                        <Checkbox
                          id={`${formId}-component-${candidate.id}`}
                          label={candidate.name ?? candidate.sku}
                          description={`SKU: ${candidate.sku}`}
                          checked={Boolean(component)}
                          onChange={(event) =>
                            setComponents((current) =>
                              event.currentTarget.checked
                                ? [...current, { variantId: candidate.id, quantity: '1' }]
                                : current.filter((item) => item.variantId !== candidate.id),
                            )
                          }
                        />
                        {component ? (
                          <Input
                            aria-label={`تعداد مصرف ${candidate.name ?? candidate.sku}`}
                            value={component.quantity}
                            inputMode="numeric"
                            onChange={(event) =>
                              setComponents((current) =>
                                current.map((item) =>
                                  item.variantId === candidate.id
                                    ? {
                                        ...item,
                                        quantity: toPersianDigits(
                                          toAsciiDigits(event.currentTarget.value),
                                        ),
                                      }
                                    : item,
                                ),
                              )
                            }
                          />
                        ) : null}
                      </div>
                    );
                  })}
              </div>
            </fieldset>
          ) : null}
        </>
      ) : null}
      {product.sizeMode === 'SIZED' ? (
        <FormField id={`${formId}-size`} label="سایز" required>
          {(props) => (
            <Select
              {...props}
              name="sizeId"
              defaultValue={variant?.size?.id ?? 'none'}
              options={[{ value: 'none', label: 'انتخاب سایز' }, ...sizeOptions]}
              required
            />
          )}
        </FormField>
      ) : (
        <Alert tone="info">
          حالت سایز این محصول «{product.sizeMode === 'FREE_SIZE' ? 'فری‌سایز' : 'بدون سایز'}» است.
        </Alert>
      )}
      <FormField id={`${formId}-weight`} label="وزن به گرم" hint="حداکثر سه رقم اعشار">
        {(props) => (
          <Input
            {...props}
            name="weightGrams"
            defaultValue={
              variant?.weightGrams === null || variant?.weightGrams === undefined
                ? ''
                : toPersianDigits(variant.weightGrams)
            }
            placeholder="مثلاً ۴٫۲۵۰"
            inputMode="decimal"
            onInput={localizeNumberInput}
          />
        )}
      </FormField>
      <FormField id={`${formId}-length`} label="طول تنوع به میلی‌متر">
        {(props) => (
          <Input
            {...props}
            name="lengthMm"
            defaultValue={variant?.lengthMm == null ? '' : toPersianDigits(variant.lengthMm)}
            placeholder="مثلاً ۲۳۰"
            inputMode="numeric"
            onInput={localizeNumberInput}
          />
        )}
      </FormField>
      <FormField
        id={`${formId}-sale-price`}
        label="قیمت فروش این تنوع"
        hint="در صورت خالی‌بودن، قیمت پیش‌فرض محصول استفاده می‌شود."
      >
        {(props) => (
          <MoneyInput
            {...props}
            name="salePriceToman"
            defaultValue={
              variant?.salePriceToman === null || variant?.salePriceToman === undefined
                ? ''
                : toPersianDigits(variant.salePriceToman)
            }
            placeholder="مثلاً ۴٬۷۰۰٬۰۰۰"
          />
        )}
      </FormField>
      <FormField id={`${formId}-compare-price`} label="قیمت قبل از تخفیف این تنوع">
        {(props) => (
          <MoneyInput
            {...props}
            name="compareAtPriceToman"
            defaultValue={
              variant?.compareAtPriceToman === null || variant?.compareAtPriceToman === undefined
                ? ''
                : toPersianDigits(variant.compareAtPriceToman)
            }
            placeholder="مثلاً ۵٬۲۰۰٬۰۰۰"
          />
        )}
      </FormField>
      {!variant && inventoryMode === 'OWN' && activeWarehouses.length > 0 ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <ProductInitialStockFields
            id={formId}
            warehouses={activeWarehouses}
            warehouse={stockWarehouse}
            quantity={stockQuantity}
            quantityError={stockError.quantity}
            warehouseError={stockError.warehouse}
            disabled={stockDisabled}
            onWarehouseChange={(value) => {
              setStockWarehouseId(value);
              setStockError({});
            }}
            onQuantityChange={(value) => {
              setStockQuantity(value);
              setStockError({});
            }}
          />
        </div>
      ) : null}
      {!variant &&
      inventoryMode === 'OWN' &&
      !activeWarehouses.length &&
      product.status === 'ACTIVE' ? (
        <p className="text-sm">
          برای افزودن تنوع مستقل به محصول منتشرشده، مجوز انبار و یک انبار فعال لازم است.
        </p>
      ) : null}
      <Checkbox
        id={`${formId}-active`}
        name="isActive"
        label="تنوع فعال باشد"
        description="تنوع غیرفعال برای خرید و عملیات جدید در دسترس نیست."
        defaultChecked={variant?.active ?? true}
      />
    </form>
  );
}

function VariantSheet({
  product,
  sizes,
  variant,
  inventory,
  triggerLabel,
  triggerVariant = 'outline',
}: Readonly<{
  product: AdminProduct;
  sizes: readonly CatalogSize[];
  variant?: AdminProductVariant;
  inventory?: ProductInventoryAccess;
  triggerLabel: string;
  triggerVariant?: 'primary' | 'outline' | 'ghost';
}>) {
  const formId = useId();
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [retry, setRetry] = useState(false);

  return (
    <BottomSheet
      open={open}
      onOpenChange={(next) => {
        if (next || (!pending && !retry)) setOpen(next);
      }}
    >
      <BottomSheetTrigger asChild>
        <Button
          variant={triggerVariant}
          size="sm"
          disabled={!variant && product.sizeMode === 'SIZED' && !sizes.some((size) => size.active)}
        >
          {triggerLabel}
        </Button>
      </BottomSheetTrigger>
      <BottomSheetContent
        title={variant ? `ویرایش ${toPersianDigits(variant.sku)}` : 'افزودن تنوع جدید'}
        description={
          retry
            ? 'پیگیری همان اطلاعات درخواست قبلی را دوباره می‌فرستد.'
            : 'SKU، سایز، وزن و وضعیت دسترسی این تنوع را مدیریت کنید.'
        }
        footer={
          <>
            <Button variant="outline" onClick={() => setOpen(false)} disabled={pending || retry}>
              انصراف
            </Button>
            <Button type="submit" form={formId} loading={pending}>
              {retry ? 'پیگیری همان ثبت' : variant ? 'ذخیره تغییرات' : 'افزودن تنوع'}
            </Button>
          </>
        }
      >
        <VariantForm
          formId={formId}
          product={product}
          sizes={sizes}
          variant={variant}
          inventory={inventory}
          stockDisabled={pending || retry}
          onSaved={() => setOpen(false)}
          onPendingChange={setPending}
          onRetryChange={setRetry}
        />
      </BottomSheetContent>
    </BottomSheet>
  );
}

function VariantMobileCard({
  product,
  sizes,
  variant,
}: Readonly<{
  product: AdminProduct;
  sizes: readonly CatalogSize[];
  variant: AdminProductVariant;
}>) {
  const formId = useId();
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);

  return (
    <MobileDataCard
      eyebrow={`SKU: ${toPersianDigits(variant.sku)}`}
      title={variant.name ?? variant.size?.label ?? 'تنوع بدون نام'}
      status={statusBadge(variant.active)}
      items={[
        {
          label: 'مدل موجودی',
          value: variant.inventoryMode === 'COMPONENTS' ? 'ترکیبی' : 'مستقل',
        },
        { label: 'سایز', value: variant.size?.label ?? 'ندارد' },
        { label: 'وزن', value: formatWeight(variant.weightGrams) },
        {
          label: 'قیمت فروش',
          value: formatAdminToman(variant.salePriceToman ?? product.salePriceToman ?? 0),
        },
      ]}
      detailsTitle={`تنوع ${toPersianDigits(variant.sku)}`}
      detailsDescription="جزئیات کامل و امکان ویرایش سریع"
      detailsOpen={open}
      onDetailsOpenChange={setOpen}
      details={
        <VariantForm
          formId={formId}
          product={product}
          sizes={sizes}
          variant={variant}
          onSaved={() => setOpen(false)}
          onPendingChange={setPending}
        />
      }
      detailsFooter={
        <Button type="submit" form={formId} loading={pending}>
          ذخیره تغییرات
        </Button>
      }
    />
  );
}

type SizeFormProps = Readonly<{
  formId: string;
  sizeGroups: readonly CatalogSizeGroup[];
  size?: CatalogSize;
  onSaved: () => void;
  onPendingChange: (pending: boolean) => void;
}>;

function SizeForm({ formId, sizeGroups, size, onSaved, onPendingChange }: SizeFormProps) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const activeGroups = sizeGroups.filter((group) => group.active);
  const defaultGroupId =
    size?.groupId ?? (activeGroups.length === 1 ? activeGroups[0]?.id : undefined) ?? 'none';

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const code = String(formData.get('code') ?? '').trim();
    const label = String(formData.get('label') ?? '').trim();
    const groupId = String(formData.get('groupId') ?? 'none');
    const sortOrder = optionalNumber(formData, 'sortOrder');
    if (!code || !label || groupId === 'none') {
      return setError('گروه، کد و عنوان نمایشی سایز الزامی هستند.');
    }
    if (
      sortOrder === undefined ||
      sortOrder === null ||
      !Number.isInteger(sortOrder) ||
      sortOrder < 0
    ) {
      return setError('ترتیب نمایش باید یک عدد صحیح صفر یا بزرگ‌تر باشد.');
    }

    setError(null);
    onPendingChange(true);
    try {
      const response = await fetch(size ? `/api/catalog/sizes/${size.id}` : '/api/catalog/sizes', {
        method: size ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          groupId,
          code,
          label,
          sortOrder,
          isActive: formData.get('isActive') === 'on',
        }),
      });
      const responsePayload = (await response.json().catch(() => null)) as unknown;
      if (!response.ok) throw new Error(apiError(responsePayload));
      onSaved();
      router.refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : apiError(null));
    } finally {
      onPendingChange(false);
    }
  }

  return (
    <form id={formId} onSubmit={(event) => void submit(event)} className="space-y-4">
      {error ? (
        <Alert tone="danger" title="ذخیره سایز ناموفق بود">
          {error}
        </Alert>
      ) : null}
      <FormField id={`${formId}-group`} label="گروه سایزبندی" required>
        {(props) => (
          <Select
            {...props}
            name="groupId"
            defaultValue={defaultGroupId}
            options={[
              { value: 'none', label: 'انتخاب گروه' },
              ...sizeGroups
                .filter((group) => group.active || group.id === size?.groupId)
                .map((group) => ({ value: group.id, label: group.name })),
            ]}
          />
        )}
      </FormField>
      <FormField id={`${formId}-code`} label="کد سایز" required>
        {(props) => (
          <Input
            {...props}
            name="code"
            defaultValue={size?.code}
            placeholder="مثلاً 52 یا XL"
            dir="ltr"
            maxLength={50}
            required
          />
        )}
      </FormField>
      <FormField id={`${formId}-label`} label="عنوان نمایشی" required>
        {(props) => (
          <Input
            {...props}
            name="label"
            defaultValue={size?.label}
            placeholder="مثلاً سایز ۵۲"
            maxLength={100}
            required
          />
        )}
      </FormField>
      <FormField id={`${formId}-order`} label="ترتیب نمایش" required>
        {(props) => (
          <Input
            {...props}
            name="sortOrder"
            defaultValue={toPersianDigits(size?.sortOrder ?? 0)}
            inputMode="numeric"
            onInput={localizeNumberInput}
            required
          />
        )}
      </FormField>
      <Checkbox
        id={`${formId}-active`}
        name="isActive"
        label="سایز فعال باشد"
        description="سایز غیرفعال هنگام افزودن تنوع جدید قابل انتخاب نیست."
        defaultChecked={size?.active ?? true}
      />
    </form>
  );
}

function SizeSheet({
  sizeGroups,
  size,
}: Readonly<{ sizeGroups: readonly CatalogSizeGroup[]; size?: CatalogSize }>) {
  const formId = useId();
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  return (
    <BottomSheet open={open} onOpenChange={setOpen}>
      <BottomSheetTrigger asChild>
        <Button variant={size ? 'ghost' : 'outline'} size="sm">
          {size ? 'ویرایش' : 'افزودن سایز'}
        </Button>
      </BottomSheetTrigger>
      <BottomSheetContent
        title={size ? `ویرایش ${size.label}` : 'افزودن سایز جدید'}
        description="سایزها در تمام محصولات سایزبندی‌شده قابل استفاده هستند."
        footer={
          <>
            <Button variant="outline" onClick={() => setOpen(false)} disabled={pending}>
              انصراف
            </Button>
            <Button type="submit" form={formId} loading={pending}>
              ذخیره سایز
            </Button>
          </>
        }
      >
        <SizeForm
          formId={formId}
          sizeGroups={sizeGroups}
          size={size}
          onSaved={() => setOpen(false)}
          onPendingChange={setPending}
        />
      </BottomSheetContent>
    </BottomSheet>
  );
}

function SizeMobileCard({
  sizeGroups,
  size,
  canWrite,
}: Readonly<{
  sizeGroups: readonly CatalogSizeGroup[];
  size: CatalogSize;
  canWrite: boolean;
}>) {
  const formId = useId();
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  return (
    <MobileDataCard
      eyebrow={`کد ${toPersianDigits(size.code)}`}
      title={size.label}
      status={statusBadge(size.active)}
      items={[
        { label: 'گروه', value: size.group.name },
        { label: 'ترتیب نمایش', value: formatAdminInteger(size.sortOrder) },
      ]}
      detailsTitle={`سایز ${size.label}`}
      detailsDescription="جزئیات کامل و امکان ویرایش سریع"
      detailsLabel={canWrite ? 'مشاهده جزئیات و عملیات' : 'مشاهده جزئیات'}
      detailsOpen={open}
      onDetailsOpenChange={setOpen}
      details={
        canWrite ? (
          <SizeForm
            formId={formId}
            sizeGroups={sizeGroups}
            size={size}
            onSaved={() => setOpen(false)}
            onPendingChange={setPending}
          />
        ) : (
          <Alert tone="neutral">برای ویرایش سایز به مجوز مدیریت کاتالوگ نیاز دارید.</Alert>
        )
      }
      detailsFooter={
        canWrite ? (
          <Button type="submit" form={formId} loading={pending}>
            ذخیره تغییرات
          </Button>
        ) : undefined
      }
    />
  );
}

export function ProductVariantManager({ product, sizes, inventory }: ProductVariantManagerProps) {
  const variantColumns: readonly DataTableColumn<AdminProductVariant>[] = [
    {
      id: 'sku',
      header: 'SKU',
      cell: (variant) => <span dir="ltr">{toPersianDigits(variant.sku)}</span>,
    },
    { id: 'name', header: 'نام تنوع', cell: (variant) => variant.name ?? '—' },
    { id: 'size', header: 'سایز', cell: (variant) => variant.size?.label ?? '—' },
    { id: 'weight', header: 'وزن', cell: (variant) => formatWeight(variant.weightGrams) },
    {
      id: 'inventory-mode',
      header: 'مدل موجودی',
      cell: (variant) =>
        variant.inventoryMode === 'COMPONENTS'
          ? `ترکیبی (${toPersianDigits(variant.components.length)} جزء)`
          : 'مستقل',
    },
    {
      id: 'price',
      header: 'قیمت فروش',
      cell: (variant) => formatAdminToman(variant.salePriceToman ?? product.salePriceToman ?? 0),
    },
    { id: 'status', header: 'وضعیت', cell: (variant) => statusBadge(variant.active) },
    {
      id: 'actions',
      header: 'عملیات',
      cell: (variant) => (
        <VariantSheet
          product={product}
          sizes={sizes}
          variant={variant}
          triggerLabel="ویرایش"
          triggerVariant="ghost"
        />
      ),
    },
  ];
  return (
    <div className="space-y-6">
      <Card
        title="تنوع‌ها و SKU"
        description={`${formatAdminInteger(product.variants.length)} تنوع برای این محصول ثبت شده است.`}
        action={
          <VariantSheet
            product={product}
            sizes={sizes}
            inventory={inventory}
            triggerLabel="افزودن تنوع"
            triggerVariant="primary"
          />
        }
      >
        {product.sizeMode === 'SIZED' && !sizes.some((size) => size.active) ? (
          <Alert tone="warning" className="mb-4">
            برای افزودن تنوع، ابتدا یک سایز فعال در بخش پایین صفحه بسازید.
          </Alert>
        ) : null}
        <SavedVariantBatch product={product} />
        <ResponsiveDataView
          mobileLabel="کارت‌های تنوع محصول"
          renderMobileCard={(variant) => (
            <VariantMobileCard product={product} sizes={sizes} variant={variant} />
          )}
          caption="جدول تنوع‌های محصول"
          columns={variantColumns}
          rows={product.variants}
          getRowKey={(variant) => variant.id}
          emptyTitle="تنوعی ثبت نشده است"
          emptyDescription="برای قابل فروش شدن محصول حداقل یک تنوع فعال بسازید."
          compact
        />
      </Card>
      {inventory ? (
        <ProductStockManager
          productId={product.id}
          revision={product.variants.map(({ id, updatedAt }) => `${id}:${updatedAt}`).join(',')}
          {...inventory}
        />
      ) : null}
      {inventory?.dedicatedEnabled && (
        <div id="product-dedicated-stock">
          <DedicatedInventoryView
            productId={product.id}
            warehouses={inventory.warehouses}
            canWrite={inventory.canWrite}
            revision={product.variants.map(({ id, updatedAt }) => `${id}:${updatedAt}`).join(',')}
          />
        </div>
      )}
    </div>
  );
}

type SizeGroupFormProps = Readonly<{
  formId: string;
  group?: CatalogSizeGroup;
  onSaved: () => void;
  onPendingChange: (pending: boolean) => void;
}>;

function SizeGroupForm({ formId, group, onSaved, onPendingChange }: SizeGroupFormProps) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const code = String(formData.get('code') ?? '').trim();
    const name = String(formData.get('name') ?? '').trim();
    const selectionLabel = String(formData.get('selectionLabel') ?? '').trim();
    const cartLabel = String(formData.get('cartLabel') ?? '').trim();
    const sortOrder = optionalNumber(formData, 'sortOrder');
    if (!code || !name || !selectionLabel || !cartLabel) {
      return setError('کد، نام و عنوان‌های نمایشی گروه الزامی هستند.');
    }
    if (sortOrder === undefined || sortOrder === null || !Number.isInteger(sortOrder)) {
      return setError('ترتیب نمایش باید یک عدد صحیح صفر یا بزرگ‌تر باشد.');
    }

    setError(null);
    onPendingChange(true);
    try {
      const response = await fetch(
        group ? `/api/catalog/size-groups/${group.id}` : '/api/catalog/size-groups',
        {
          method: group ? 'PATCH' : 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            code,
            name,
            selectionLabel,
            cartLabel,
            sortOrder,
            isActive: formData.get('isActive') === 'on',
          }),
        },
      );
      const payload = (await response.json().catch(() => null)) as unknown;
      if (!response.ok) throw new Error(apiError(payload));
      onSaved();
      router.refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : apiError(null));
    } finally {
      onPendingChange(false);
    }
  }

  return (
    <form id={formId} onSubmit={(event) => void submit(event)} className="space-y-4">
      {error ? <Alert tone="danger">{error}</Alert> : null}
      <FormField id={`${formId}-code`} label="کد گروه" required>
        {(props) => (
          <Input
            {...props}
            name="code"
            defaultValue={group?.code}
            placeholder="مثلاً NECKLACE_LENGTH"
            dir="ltr"
            maxLength={50}
          />
        )}
      </FormField>
      <FormField id={`${formId}-name`} label="نام گروه" required>
        {(props) => (
          <Input
            {...props}
            name="name"
            defaultValue={group?.name}
            placeholder="مثلاً طول گردنبند"
            maxLength={100}
          />
        )}
      </FormField>
      <FormField id={`${formId}-selection-label`} label="عنوان انتخاب در صفحه محصول" required>
        {(props) => (
          <Input
            {...props}
            name="selectionLabel"
            defaultValue={group?.selectionLabel}
            placeholder="مثلاً انتخاب طول"
            maxLength={100}
          />
        )}
      </FormField>
      <FormField id={`${formId}-cart-label`} label="عنوان در سبد و سفارش" required>
        {(props) => (
          <Input
            {...props}
            name="cartLabel"
            defaultValue={group?.cartLabel}
            placeholder="مثلاً طول"
            maxLength={50}
          />
        )}
      </FormField>
      <FormField id={`${formId}-order`} label="ترتیب نمایش" required>
        {(props) => (
          <Input
            {...props}
            name="sortOrder"
            defaultValue={toPersianDigits(group?.sortOrder ?? 0)}
            inputMode="numeric"
            onInput={localizeNumberInput}
          />
        )}
      </FormField>
      <Checkbox
        id={`${formId}-active`}
        name="isActive"
        label="گروه فعال باشد"
        description="گروه غیرفعال برای سایزهای جدید قابل انتخاب نیست."
        defaultChecked={group?.active ?? true}
      />
    </form>
  );
}

function SizeGroupSheet({ group }: Readonly<{ group?: CatalogSizeGroup }>) {
  const formId = useId();
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  return (
    <BottomSheet open={open} onOpenChange={setOpen}>
      <BottomSheetTrigger asChild>
        <Button variant={group ? 'ghost' : 'outline'} size="sm">
          {group ? 'ویرایش' : 'افزودن گروه'}
        </Button>
      </BottomSheetTrigger>
      <BottomSheetContent
        title={group ? `ویرایش ${group.name}` : 'افزودن گروه سایزبندی'}
        description="هر گروه مجموعه مقادیر مرتبط و واژگان نمایشی خودش را دارد."
        footer={
          <>
            <Button variant="outline" onClick={() => setOpen(false)} disabled={pending}>
              انصراف
            </Button>
            <Button type="submit" form={formId} loading={pending}>
              ذخیره گروه
            </Button>
          </>
        }
      >
        <SizeGroupForm
          formId={formId}
          group={group}
          onSaved={() => setOpen(false)}
          onPendingChange={setPending}
        />
      </BottomSheetContent>
    </BottomSheet>
  );
}

export function CatalogSizeGroupManager({
  groups,
  canWrite = true,
}: Readonly<{ groups: readonly CatalogSizeGroup[]; canWrite?: boolean }>) {
  const columns: readonly DataTableColumn<CatalogSizeGroup>[] = [
    { id: 'name', header: 'نام گروه', cell: (group) => group.name },
    { id: 'selection', header: 'عنوان انتخاب', cell: (group) => group.selectionLabel },
    { id: 'cart', header: 'عنوان سبد', cell: (group) => group.cartLabel },
    { id: 'status', header: 'وضعیت', cell: (group) => statusBadge(group.active) },
    ...(canWrite
      ? ([
          {
            id: 'actions',
            header: 'عملیات',
            cell: (group: CatalogSizeGroup) => <SizeGroupSheet group={group} />,
          },
        ] as const)
      : []),
  ];

  return (
    <Card
      title="گروه‌های سایزبندی"
      description="گروه‌های انگشتر، طول گردنبند و طول دستبند را جداگانه مدیریت کنید."
      action={canWrite ? <SizeGroupSheet /> : undefined}
    >
      <ResponsiveDataView
        mobileLabel="کارت‌های گروه سایزبندی"
        renderMobileCard={(group) => <SizeGroupMobileCard group={group} canWrite={canWrite} />}
        caption="جدول گروه‌های سایزبندی"
        columns={columns}
        rows={groups}
        getRowKey={(group) => group.id}
        emptyTitle="گروهی ثبت نشده است"
        emptyDescription="اولین گروه سایزبندی را اضافه کنید."
        compact
      />
    </Card>
  );
}

function SizeGroupMobileCard({
  group,
  canWrite,
}: Readonly<{ group: CatalogSizeGroup; canWrite: boolean }>) {
  const formId = useId();
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);

  return (
    <MobileDataCard
      eyebrow={group.code}
      title={group.name}
      status={statusBadge(group.active)}
      items={[
        { label: 'عنوان انتخاب', value: group.selectionLabel },
        { label: 'عنوان سبد', value: group.cartLabel },
      ]}
      detailsTitle={`گروه ${group.name}`}
      detailsDescription="جزئیات کامل و امکان ویرایش سریع"
      detailsLabel={canWrite ? 'مشاهده جزئیات و عملیات' : 'مشاهده جزئیات'}
      detailsOpen={open}
      onDetailsOpenChange={setOpen}
      details={
        canWrite ? (
          <SizeGroupForm
            formId={formId}
            group={group}
            onSaved={() => setOpen(false)}
            onPendingChange={setPending}
          />
        ) : (
          <Alert tone="neutral">برای ویرایش گروه به مجوز مدیریت کاتالوگ نیاز دارید.</Alert>
        )
      }
      detailsFooter={
        canWrite ? (
          <Button type="submit" form={formId} loading={pending}>
            ذخیره تغییرات
          </Button>
        ) : undefined
      }
    />
  );
}

export function CatalogSizeManager({
  sizes,
  sizeGroups,
  canWrite = true,
}: Readonly<{
  sizes: readonly CatalogSize[];
  sizeGroups: readonly CatalogSizeGroup[];
  canWrite?: boolean;
}>) {
  const sizeColumns: readonly DataTableColumn<CatalogSize>[] = [
    { id: 'label', header: 'عنوان', cell: (size) => size.label },
    { id: 'code', header: 'کد', cell: (size) => toPersianDigits(size.code) },
    { id: 'group', header: 'گروه', cell: (size) => size.group.name },
    { id: 'order', header: 'ترتیب', cell: (size) => formatAdminInteger(size.sortOrder) },
    { id: 'status', header: 'وضعیت', cell: (size) => statusBadge(size.active) },
    ...(canWrite
      ? ([
          {
            id: 'actions',
            header: 'عملیات',
            cell: (size: CatalogSize) => <SizeSheet sizeGroups={sizeGroups} size={size} />,
          },
        ] as const)
      : []),
  ];

  return (
    <Card
      title="سایزهای کاتالوگ"
      description="سایزهای مشترک محصولات سایزبندی‌شده را تعریف، مرتب یا غیرفعال کنید."
      action={canWrite ? <SizeSheet sizeGroups={sizeGroups} /> : undefined}
    >
      <ResponsiveDataView
        mobileLabel="کارت‌های سایز کاتالوگ"
        renderMobileCard={(size) => (
          <SizeMobileCard sizeGroups={sizeGroups} size={size} canWrite={canWrite} />
        )}
        caption="جدول سایزهای کاتالوگ"
        columns={sizeColumns}
        rows={sizes}
        getRowKey={(size) => size.id}
        emptyTitle="سایزی ثبت نشده است"
        emptyDescription="اولین سایز کاتالوگ را اضافه کنید."
        compact
      />
    </Card>
  );
}
