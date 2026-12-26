import { loadProductSourcing } from '@/lib/suppliers/suppliers-data';
import { randomUUID } from 'node:crypto';
import { ProductDraftWorkspace } from '@/components/products/product-draft-workspace';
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
import {
  loadProductFormDraft,
  productFormDraftUuid,
} from '@/lib/catalog/product-form-draft-server';

export const dynamic = 'force-dynamic';

type Props = Readonly<{
  searchParams: Promise<{
    importDraftId?: string;
    template?: string;
    duplicateFrom?: string;
    after?: string;
    draft?: string;
  }>;
}>;

export default async function NewProductPage({ searchParams }: Props) {
  const {
    importDraftId: inputSupplierDraftId,
    template,
    duplicateFrom,
    after,
    draft,
  } = await searchParams;
  const inputSourceId =
    typeof duplicateFrom === 'string' && productFormDraftUuid.test(duplicateFrom)
      ? duplicateFrom.toLowerCase()
      : undefined;
  const requestedDraftId =
    typeof draft === 'string' && productFormDraftUuid.test(draft) ? draft.toLowerCase() : undefined;
  const previousProductId =
    !inputSupplierDraftId &&
    duplicateFrom === undefined &&
    typeof after === 'string' &&
    productFormDraftUuid.test(after)
      ? after.toLowerCase()
      : undefined;
  const invalidSource =
    duplicateFrom !== undefined && (!inputSourceId || Boolean(inputSupplierDraftId));
  const carriedTemplate =
    inputSupplierDraftId || duplicateFrom ? undefined : parseProductTemplateChoice(template);
  const query = new URLSearchParams();
  if (inputSupplierDraftId) query.set('importDraftId', inputSupplierDraftId);
  if (inputSourceId) query.set('duplicateFrom', inputSourceId);
  if (requestedDraftId) query.set('draft', requestedDraftId);
  if (carriedTemplate) query.set('template', carriedTemplate);
  if (previousProductId) query.set('after', previousProductId);
  const returnTo = query.size ? `/products/new?${query}` : '/products/new';
  const user = await requireAdminSession({ permissions: ['catalog.write'], returnTo });
  if (invalidSource || (draft !== undefined && !requestedDraftId)) {
    return (
      <main className="admin-container py-6">
        <p role="alert">شناسهٔ پیش‌نویس یا محصول مبدأ معتبر نیست.</p>
        <ButtonLink href="/products" variant="outline" className="mt-4">
          بازگشت به محصولات
        </ButtonLink>
      </main>
    );
  }
  const remote = requestedDraftId ? await loadProductFormDraft(requestedDraftId) : null;
  const importDraftId = remote ? (remote.supplierDraftId ?? undefined) : inputSupplierDraftId;
  const sourceId = remote ? (remote.duplicateFromId ?? undefined) : inputSourceId;
  const canLoadWarehouses =
    user.permissions.includes('inventory.read') && user.permissions.includes('inventory.write');
  const [
    data,
    importDraft,
    definitions,
    gift,
    warehouses,
    templates,
    sourceAttributes,
    productSourcing,
  ] = await Promise.all([
    loadProductForm(sourceId, Boolean(sourceId)),
    importDraftId ? loadSupplierImportDraft(importDraftId) : Promise.resolve(null),
    loadAttributeDefinitions(),
    loadProductGiftOptions(),
    canLoadWarehouses && !sourceId ? loadInventoryWarehouses() : undefined,
    loadProductFormTemplateChoices(),
    sourceId ? loadProductTypedAttributes(sourceId, true) : null,
    user.permissions.includes('pricing.read') ? loadProductSourcing() : undefined,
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
  const previouslyImported = importedProduct || importDraft?.status === 'IMPORTED';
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
      <ButtonLink href="/products/drafts" variant="outline" size="sm" className="mt-4">
        پیش‌نویس‌های ثبت محصول
      </ButtonLink>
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
      {remote?.productId && data ? (
        <ProductDraftWorkspace
          key={returnTo}
          data={data}
          mode="create"
          draftId={remote.id}
          ownerId={user.id}
          allowStorefrontPreview={user.permissions.includes('catalog.read')}
          productSourcing={productSourcing}
          canEditSourcing={user.permissions.includes('pricing.write')}
          remote={remote}
          requested
        />
      ) : sourceId && !duplicate ? (
        <p role="alert" className="mt-6 text-sm text-[var(--admin-color-danger)]">
          دادهٔ معتبر محصول مبدأ برای تکثیر در دسترس نیست.
        </p>
      ) : unavailableDraft ? (
        <p role="alert" className="mt-6 text-sm text-[var(--admin-color-danger)]">
          پیش‌نویس انتخاب‌شده دریافت نشد یا دیگر در دسترس نیست.
        </p>
      ) : previouslyImported ? (
        <div className="mt-6 rounded-[var(--admin-radius-lg)] border border-[var(--admin-color-border)] p-5">
          <p role="status" className="text-sm">
            {importedProduct
              ? `این پیش‌نویس قبلاً به محصول «${importedProduct.name}» تبدیل شده است.`
              : 'این پیش‌نویس قبلاً وارد کاتالوگ شده است. پیوند محصول در دسترس نیست.'}
          </p>
          <ButtonLink
            href={importedProduct ? `/products/${importedProduct.id}/edit` : '/product-imports'}
            className="mt-4"
          >
            {importedProduct ? 'ویرایش محصول ساخته‌شده' : 'بازگشت به محصولات دریافتی'}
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
        <ProductDraftWorkspace
          key={returnTo}
          draftId={requestedDraftId ?? randomUUID()}
          ownerId={user.id}
          allowStorefrontPreview={user.permissions.includes('catalog.read')}
          productSourcing={productSourcing}
          canEditSourcing={user.permissions.includes('pricing.write')}
          requested={Boolean(requestedDraftId)}
          remote={remote}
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
