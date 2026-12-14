import { ProductComplementRules } from '@/components/categories/product-complement-rules';
import { Alert } from '@/components/ui/alert';
import { ButtonLink } from '@/components/ui/button';
import { requireAdminSession } from '@/lib/auth/session';
import {
  loadAttributeDefinitions,
  loadCategoryManagement,
  loadProductComplementRules,
} from '@/lib/catalog/catalog-data';

export const dynamic = 'force-dynamic';

export default async function CategoryComplementsPage() {
  const user = await requireAdminSession({
    permissions: ['catalog.read'],
    returnTo: '/categories/complements',
  });
  const [categories, attributes, rules] = await Promise.all([
    loadCategoryManagement(),
    loadAttributeDefinitions(),
    loadProductComplementRules(),
  ]);
  return (
    <main className="admin-container space-y-5 py-6 sm:py-8 lg:py-10">
      <ButtonLink href="/categories" variant="ghost" size="sm">
        بازگشت به دسته‌بندی‌ها
      </ButtonLink>
      <h1 className="text-2xl font-black sm:text-3xl">قواعد پیشنهاد مکمل</h1>
      {categories.failed || attributes.failed || rules.failed ? (
        <Alert tone="danger">اطلاعات قواعد یا کاتالوگ دریافت نشد. صفحه را تازه کنید.</Alert>
      ) : (
        <ProductComplementRules
          categories={categories.data ?? []}
          definitions={attributes.data ?? []}
          initialRules={rules.data ?? []}
          canWrite={user.permissions.includes('catalog.write')}
        />
      )}
    </main>
  );
}
