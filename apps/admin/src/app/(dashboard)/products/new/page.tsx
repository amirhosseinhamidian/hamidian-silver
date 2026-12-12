import { ProductForm } from '@/components/products/product-form';
import { Badge } from '@/components/ui/badge';
import { ButtonLink } from '@/components/ui/button';
import { requireAdminSession } from '@/lib/auth/session';
import {
  loadAttributeDefinitions,
  loadProductForm,
  loadProductFormTemplateChoices,
  loadProductGiftOptions,
  loadProductTypedAttributes,
} from '@/lib/catalog/catalog-data';
import { loadInventoryWarehouses } from '@/lib/inventory/inventory-data';
import { formatAdminInteger } from '@/lib/presentation/formatters';
import { loadSupplierImportDraft } from '@/lib/supplier-imports/supplier-imports-data';
import { parseProductTemplateChoice } from '@/lib/catalog/product-form-templates';
import { prepareProductDuplicate } from '@/lib/catalog/product-duplicate';

export const dynamic = 'force-dynamic';

type Props = Readonly<{
  searchParams: Promise<{
    importDraftId?: string;
    template?: string;
    duplicateFrom?: string;
    after?: string;
  }>;
}>;

const productIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;

export default async function NewProductPage({ searchParams }: Props) {
  const { importDraftId, template, duplicateFrom, after } = await searchParams;
  const sourceId =
    typeof duplicateFrom === 'string' && productIdPattern.test(duplicateFrom)
      ? duplicateFrom.toLowerCase()
      : undefined;
  const previousProductId =
    !importDraftId &&
    duplicateFrom === undefined &&
    typeof after === 'string' &&
    productIdPattern.test(after)
      ? after.toLowerCase()
      : undefined;
  const invalidSource = duplicateFrom !== undefined && (!sourceId || Boolean(importDraftId));
  const carriedTemplate =
    importDraftId || duplicateFrom ? undefined : parseProductTemplateChoice(template);
  const query = new URLSearchParams();
  if (importDraftId) query.set('importDraftId', importDraftId);
  if (sourceId) query.set('duplicateFrom', sourceId);
  if (carriedTemplate) query.set('template', carriedTemplate);
  if (previousProductId) query.set('after', previousProductId);
  const returnTo = query.size ? `/products/new?${query}` : '/products/new';
  const user = await requireAdminSession({ permissions: ['catalog.write'], returnTo });
  if (invalidSource) {
    return (
      <main className="admin-container py-6">
        <p role="alert">محصول مبدأ تکثیر معتبر نیست.</p>
        <ButtonLink href="/products" variant="outline" className="mt-4">
          بازگشت به محصولات
        </ButtonLink>
      </main>
    );
  }
  const canLoadWarehouses =
    user.permissions.includes('inventory.read') && user.permissions.includes('inventory.write');
  const [data, importDraft, definitions, gift, warehouses, templates, sourceAttributes] =
    await Promise.all([
      loadProductForm(sourceId, Boolean(sourceId)),
      importDraftId ? loadSupplierImportDraft(importDraftId) : Promise.resolve(null),
      loadAttributeDefinitions(),
      loadProductGiftOptions(),
      canLoadWarehouses && !sourceId ? loadInventoryWarehouses() : undefined,
      loadProductFormTemplateChoices(),
      sourceId ? loadProductTypedAttributes(sourceId, true) : null,
    ]);
  const source = sourceId ? data?.product : null;
  const duplicate =
    source &&
    source.kind !== 'WATCH' &&
    data &&
    sourceAttributes?.data &&
    definitions.data &&
    !gift.failed
      ? prepareProductDuplicate(source, data, sourceAttributes.data, definitions.data, gift.data)
      : undefined;
  const unavailableDraft = Boolean(importDraftId && !importDraft);
  const importedProduct = importDraft?.product;
  const rejectedDraft = importDraft?.status === 'REJECTED';

  return (
    <main className="admin-container py-6 sm:py-8 lg:py-10">
      <header>
        {sourceId ? null : <Badge tone="info">مرحله {formatAdminInteger(5)}</Badge>}
        <h1 className="mt-3 text-2xl font-black sm:text-3xl">
          {sourceId ? 'تکثیر محصول' : importDraft ? 'تکمیل و ساخت محصول دریافتی' : 'افزودن محصول'}
        </h1>
        <p className="mt-2 text-sm leading-6 text-[var(--admin-color-muted)]">
          {sourceId
            ? 'اطلاعات منتقل‌شده را بازبینی و پیش‌نویس محصول مشابه را ذخیره کنید.'
            : 'اطلاعات پایه، تصاویر و همه تنوع‌های فعلی محصول را در یک مرحله ثبت کنید.'}
        </p>
      </header>
      {previousProductId && data ? (
        <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1">
          <p role="status" className="text-sm">
            فرم محصول بعدی آماده است.
          </p>
          <ButtonLink href={`/products/${previousProductId}/edit`} variant="outline" size="sm">
            مشاهدهٔ محصول قبلی
          </ButtonLink>
        </div>
      ) : null}
      {sourceId && !duplicate ? (
        <p role="alert" className="mt-6 text-sm text-[var(--admin-color-danger)]">
          دادهٔ معتبر محصول مبدأ برای تکثیر در دسترس نیست.
        </p>
      ) : unavailableDraft ? (
        <p role="alert" className="mt-6 text-sm text-[var(--admin-color-danger)]">
          پیش‌نویس انتخاب‌شده دریافت نشد یا دیگر در دسترس نیست.
        </p>
      ) : importedProduct ? (
        <div className="mt-6 rounded-[var(--admin-radius-lg)] border border-[var(--admin-color-border)] p-5">
          <p className="text-sm">
            این پیش‌نویس قبلاً به محصول «{importedProduct.name}» تبدیل شده است.
          </p>
          <ButtonLink href={`/products/${importedProduct.id}/edit`} className="mt-4">
            ویرایش محصول ساخته‌شده
          </ButtonLink>
        </div>
      ) : rejectedDraft ? (
        <div className="mt-6 rounded-[var(--admin-radius-lg)] border border-[var(--admin-color-border)] p-5">
          <p className="text-sm">
            این پیش‌نویس رد شده است. ابتدا وضعیت آن را از فهرست بازبینی تغییر دهید.
          </p>
          <ButtonLink href="/product-imports" variant="secondary" className="mt-4">
            بازگشت به محصولات دریافتی
          </ButtonLink>
        </div>
      ) : data ? (
        <ProductForm
          key={returnTo}
          data={
            sourceId
              ? {
                  ...data,
                  product: null,
                  relatedProductIds: (data.relatedProductIds ?? []).filter((id) =>
                    data.products?.some((candidate) => candidate.id === id),
                  ),
                }
              : data
          }
          mode="create"
          duplicate={duplicate}
          importDraft={importDraft}
          attributeDefinitions={definitions.data ?? []}
          giftOptions={gift.data}
          attributesFailed={definitions.failed}
          initialStockWarehouses={warehouses}
          templates={templates.data?.items ?? []}
          templatesFailed={templates.failed}
          carriedTemplate={carriedTemplate}
        />
      ) : (
        <p role="alert" className="mt-6 text-sm text-[var(--admin-color-danger)]">
          اطلاعات پایه کاتالوگ دریافت نشد. اتصال API را بررسی کنید.
        </p>
      )}
    </main>
  );
}
