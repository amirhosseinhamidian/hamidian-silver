import { ProductFormTemplateManager } from '@/components/products/product-form-template-manager';
import { ButtonLink } from '@/components/ui/button';
import { requireAdminSession } from '@/lib/auth/session';
import {
  loadAttributeDefinitions,
  loadProductFormTemplates,
  loadProductGiftOptions,
  loadProductTemplateLookups,
} from '@/lib/catalog/catalog-data';

export const dynamic = 'force-dynamic';

export default async function ProductFormTemplatesPage({
  searchParams,
}: Readonly<{ searchParams: Promise<{ page?: string }> }>) {
  const requested = Number((await searchParams).page);
  const page =
    Number.isSafeInteger(requested) && requested >= 1 && requested <= 1_000_000 ? requested : 1;
  const user = await requireAdminSession({
    permissions: ['catalog.read'],
    returnTo: '/catalog-attributes/templates',
  });
  const [templates, data, definitions, gift] = await Promise.all([
    loadProductFormTemplates(page),
    loadProductTemplateLookups(),
    loadAttributeDefinitions(),
    loadProductGiftOptions(),
  ]);
  return (
    <main className="admin-container space-y-5 py-6 sm:py-8 lg:py-10">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-black sm:text-3xl">قالب‌های ثبت محصول</h1>
        <ButtonLink href="/catalog-attributes" variant="outline">
          رجیستری ویژگی‌ها
        </ButtonLink>
      </header>
      <ProductFormTemplateManager
        page={templates.data}
        categories={data.categories.data ?? []}
        sizeGroups={data.sizeGroups.data ?? []}
        definitions={definitions.data ?? []}
        giftOptions={gift.data}
        canWrite={user.permissions.includes('catalog.write')}
        failed={
          data.categories.failed || data.sizeGroups.failed || templates.failed || definitions.failed
        }
      />
    </main>
  );
}
