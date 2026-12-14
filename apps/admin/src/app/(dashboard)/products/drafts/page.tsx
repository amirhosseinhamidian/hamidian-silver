import { ProductDraftList } from '@/components/products/product-draft-list';
import { ButtonLink } from '@/components/ui/button';
import { requireAdminSession } from '@/lib/auth/session';
import { loadProductFormDrafts } from '@/lib/catalog/product-form-draft-server';
import { formatAdminInteger } from '@/lib/presentation/formatters';

export const dynamic = 'force-dynamic';

export default async function ProductDraftsPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string }>;
}) {
  const value = Number((await searchParams).page);
  const page = Number.isSafeInteger(value) && value >= 1 && value <= 100_000 ? value : 1;
  const user = await requireAdminSession({
    permissions: ['catalog.write'],
    returnTo: '/products/drafts',
  });
  const result = await loadProductFormDrafts(page);
  return (
    <main className="admin-container py-6 sm:py-8 lg:py-10">
      <header className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-black">پیش‌نویس‌های ثبت محصول</h1>
        <ButtonLink href="/products/new">افزودن محصول</ButtonLink>
      </header>
      {result ? (
        <>
          <ProductDraftList drafts={result.items} ownerId={user.id} />
          {page > 1 || result.total > page * result.limit ? (
            <nav aria-label="صفحات پیش‌نویس" className="mt-4 flex flex-wrap items-center gap-2">
              {page > 1 ? (
                <ButtonLink href={`?page=${page - 1}`} variant="outline">
                  صفحهٔ قبل
                </ButtonLink>
              ) : null}
              <span>صفحهٔ {formatAdminInteger(page)}</span>
              {result.total > page * result.limit ? (
                <ButtonLink href={`?page=${page + 1}`} variant="outline">
                  صفحهٔ بعد
                </ButtonLink>
              ) : null}
            </nav>
          ) : null}
        </>
      ) : (
        <p role="alert">فهرست پیش‌نویس‌ها دریافت نشد.</p>
      )}
    </main>
  );
}
