import Link from 'next/link';
import type { Ref } from 'react';
import { FiCheckCircle, FiEdit2, FiGift, FiRotateCcw } from 'react-icons/fi';
import { CatalogProductCard } from '@/components/catalog/catalog-product-card';
import { Button, ButtonLink } from '@/components/ui/button';
import { Select } from '@/components/ui/select';
import type { GiftFinderRequest, GiftFinderResults } from '@/lib/catalog/gift-finder';
import { formatTomanPrice } from '@/lib/catalog/presentation';
import type { GiftSummaryItem } from './gift-finder-steps';

export type GiftResultSort = NonNullable<GiftFinderRequest['sort']>;
export type GiftResultQuery = { sort: GiftResultSort; page: number };
export type GiftResultData = { sort: GiftResultSort; result: GiftFinderResults };
export type GiftResultSearch = {
  data?: GiftResultData;
  pending?: GiftResultQuery;
  failure?: { kind: 'error' | 'invalid' | 'disabled'; query: GiftResultQuery };
};

type Recommendation = GiftFinderResults['items'][number];
const sortOptions = [
  { value: 'relevance', label: 'بیشترین ارتباط' },
  { value: 'price-asc', label: 'کمترین قیمت' },
  { value: 'price-desc', label: 'بیشترین قیمت' },
] as const satisfies readonly { value: GiftResultSort; label: string }[];
const sections = [
  { key: 'best', title: 'بهترین انتخاب‌ها برای شما' },
  { key: 'economical', title: 'انتخاب‌های اقتصادی‌تر' },
  { key: 'other', title: 'سایر پیشنهادهای مناسب شما' },
] as const satisfies readonly { key: Recommendation['section']; title: string }[];
const numbers = new Intl.NumberFormat('fa-IR');

function recommendationReason({ reasons }: Recommendation) {
  const reason = reasons.find(({ match }) => match === 'direct') ?? reasons[0];
  if (!reason) return;
  return reason.group === 'style' ? `سبک ${reason.label}` : `مناسب برای ${reason.label}`;
}

function RequestStatus({
  pending,
  failure,
  onRetry,
}: Pick<GiftResultSearch, 'pending' | 'failure'> & {
  onRetry: (query: GiftResultQuery) => void;
}) {
  return (
    <>
      {pending && (
        <p role="status" className="text-sm text-[var(--sf-color-muted)]">
          {pending.page > 1 ? 'در حال دریافت پیشنهادهای بیشتر…' : 'در حال بررسی قیمت و موجودی…'}
        </p>
      )}
      {failure && (
        <div className="flex flex-wrap items-center gap-3 rounded-[var(--sf-radius-md)] border border-[var(--sf-color-border)] p-4 text-sm">
          {failure.kind === 'error' ? (
            <>
              <p role="alert">
                {failure.query.page > 1
                  ? 'دریافت پیشنهادهای بیشتر انجام نشد.'
                  : 'دریافت پیشنهادها انجام نشد.'}
              </p>
              <Button variant="outline" onClick={() => onRetry(failure.query)}>
                تلاش دوباره
              </Button>
            </>
          ) : failure.kind === 'invalid' ? (
            <p role="alert">یکی از انتخاب‌ها دیگر معتبر نیست. ترجیحات را بررسی کنید.</p>
          ) : (
            <p role="status">راهنمای انتخاب هدیه در حال حاضر در دسترس نیست.</p>
          )}
        </div>
      )}
    </>
  );
}

export function GiftFinderResultsView({
  heading,
  summary,
  search,
  hasBudget,
  presetTitle,
  onEdit,
  onReset,
  onBudget,
  onSort,
  onRequest,
  onProduct,
}: Readonly<{
  heading: Ref<HTMLHeadingElement>;
  summary: readonly GiftSummaryItem[];
  search: GiftResultSearch;
  hasBudget: boolean;
  presetTitle?: string;
  onEdit: (step: number, target?: GiftSummaryItem['target']) => void;
  onReset: () => void;
  onBudget: (suggested?: number) => void;
  onSort: (sort: GiftResultSort) => void;
  onRequest: (query: GiftResultQuery) => void;
  onProduct: (product: Recommendation) => void;
}>) {
  const { data, failure, pending } = search;
  const result = data?.result;
  const empty = !pending && !failure && result?.items.length === 0;
  const selections = summary.flatMap(({ title, value, values, step, target }) =>
    Array.from(new Set(values?.length ? values : value ? [value] : []), (label) => ({
      title,
      label,
      step,
      target,
    })),
  );
  const otherCount = result
    ? Math.max(0, result.total - result.items.filter(({ section }) => section !== 'other').length)
    : 0;
  const canLoadMore = result !== undefined && result.page < result.totalPages;
  const statusByLoadMore = canLoadMore && (pending?.page ?? failure?.query.page ?? 1) > 1;
  const statusBySort =
    !statusByLoadMore &&
    Boolean(pending || failure) &&
    Boolean(result?.items.some(({ section }) => section === 'other'));

  return (
    <div className="space-y-5 lg:space-y-8">
      <nav
        aria-label="مسیر صفحه"
        className="hidden items-center gap-2 text-xs text-[var(--sf-color-muted)] lg:flex"
      >
        <Link href="/" className="underline-offset-4 hover:underline">
          خانه
        </Link>
        <span aria-hidden="true">/</span>
        <button
          type="button"
          className="underline-offset-4 hover:underline"
          onClick={() => onEdit(0)}
        >
          راهنمای انتخاب هدیه
        </button>
        <span aria-hidden="true">/</span>
        <span aria-current="page">پیشنهادهای هدیه</span>
      </nav>

      <header className="flex flex-wrap items-center justify-between gap-3 lg:py-2">
        <div className="flex min-w-0 basis-full items-center justify-center gap-3 sm:gap-5 lg:flex-1 lg:justify-start">
          <div className="relative shrink-0" aria-hidden="true">
            <FiGift className="size-10 stroke-[1.4] sm:size-14" />
            <FiCheckCircle className="absolute -end-1 -bottom-1 size-4 rounded-full bg-[var(--sf-color-canvas)] sm:size-6" />
          </div>
          <div className="min-w-0 space-y-1">
            <p className="text-xs font-medium text-[var(--sf-color-muted)] sm:text-sm">
              راهنمای انتخاب هدیه
            </p>
            <h1
              ref={heading}
              tabIndex={-1}
              className="scroll-mt-24 text-xl leading-7 font-bold sm:text-3xl sm:leading-10"
            >
              پیشنهادهای هدیه برای شما
            </h1>
            <p className="text-xs leading-5 text-[var(--sf-color-muted)] sm:text-sm sm:leading-6">
              پیشنهادهایی بر اساس انتخاب‌های شما
            </p>
          </div>
        </div>
        <p className="mx-auto w-fit rounded-full bg-[var(--sf-color-surface-emphasis)] px-3 py-1 text-xs font-medium lg:mx-0">
          {presetTitle ?? 'انتخاب هدیه در ۳ مرحله تکمیل شد'}
        </p>
      </header>

      <section
        aria-labelledby="gift-result-choices"
        className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-1 rounded-[var(--sf-radius-md)] border border-[var(--sf-color-border)] bg-[var(--sf-color-surface)] px-2.5 py-1.5 sm:px-3 lg:grid-cols-[auto_minmax(0,1fr)_auto] lg:gap-x-3"
      >
        <h2 id="gift-result-choices" className="text-[0.8125rem] leading-5 font-semibold">
          انتخاب‌های شما
        </h2>
        {selections.length > 0 ? (
          <ul className="order-last col-span-2 flex min-w-0 flex-wrap gap-x-1 lg:order-none lg:col-span-1">
            {selections.map(({ title, label, step, target }) => (
              <li key={`${title}-${label}`} className="max-w-full">
                <button
                  type="button"
                  className="group inline-flex min-h-11 min-w-11 max-w-full cursor-pointer items-center justify-center rounded-sm text-[0.6875rem] leading-4 font-medium text-[var(--sf-color-muted)] sm:text-xs"
                  aria-label={`ویرایش ${title}، ${label}`}
                  onClick={() => onEdit(step, target)}
                >
                  <span className="inline-flex min-h-6 min-w-0 items-center rounded-sm bg-[var(--sf-color-surface-emphasis)] px-1.5 py-0.5 text-center wrap-anywhere whitespace-normal group-hover:bg-[var(--sf-color-border)] sm:min-h-7 sm:px-2">
                    {label}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="order-last col-span-2 pb-1 text-xs text-[var(--sf-color-muted)] lg:order-none lg:col-span-1 lg:pb-0">
            بدون ترجیح مشخص
          </p>
        )}
        <div className="flex items-center lg:border-s lg:border-[var(--sf-color-border)] lg:ps-2">
          <Button
            variant="ghost"
            size="sm"
            className="min-h-11 gap-1 px-2"
            aria-label="ویرایش انتخاب‌ها"
            onClick={() => onEdit(0)}
          >
            <FiEdit2 aria-hidden="true" className="size-3" /> ویرایش
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="min-h-11 gap-1 px-2"
            aria-label="شروع دوباره"
            onClick={onReset}
          >
            <FiRotateCcw aria-hidden="true" className="size-3" />
            شروع دوباره
          </Button>
        </div>
      </section>

      {!statusByLoadMore && !statusBySort && (
        <RequestStatus pending={pending} failure={failure} onRetry={onRequest} />
      )}

      {empty && (
        <section
          aria-labelledby="gift-results-empty"
          className="space-y-3 rounded-[var(--sf-radius-md)] border border-[var(--sf-color-border)] p-4 sm:p-6"
        >
          <h2 id="gift-results-empty" className="text-lg font-bold">
            هدیه‌ای با این انتخاب‌ها پیدا نشد
          </h2>
          <p role="status" className="text-sm leading-7 text-[var(--sf-color-muted)]">
            {result?.suggestedBudget
              ? `در این بودجه گزینه‌ای پیدا نشد. کمترین قیمتِ موجود بالاتر از سقف بودجه ${formatTomanPrice(result.suggestedBudget)} است.`
              : 'می‌توانید با تغییر بودجه، دسته یا سبک هدیه، پیشنهادهای دیگری پیدا کنید.'}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              onClick={() => onBudget(result?.suggestedBudget ?? undefined)}
            >
              {result?.suggestedBudget ? 'افزایش بودجه' : 'تغییر بودجه'}
            </Button>
            <Button variant="outline" onClick={() => onEdit(2)}>
              تغییر نوع هدیه
            </Button>
            <Button variant="outline" onClick={() => onEdit(2, 'style')}>
              تغییر سبک
            </Button>
          </div>
        </section>
      )}

      {result &&
        data &&
        sections.map(({ key, title }) => {
          const items = result.items.filter(({ section }) => section === key);
          if (!items.length) return null;
          return (
            <section
              key={key}
              aria-labelledby={`gift-results-${key}`}
              className="min-w-0 space-y-3"
            >
              <div className="flex flex-wrap items-end justify-between gap-2">
                <div className="space-y-1">
                  <h2 id={`gift-results-${key}`} className="text-lg font-bold sm:text-2xl">
                    {title}
                  </h2>
                  {key === 'economical' && (
                    <p className="text-xs text-[var(--sf-color-muted)] sm:text-sm">
                      هدیه‌هایی با قیمت کمتر{hasBudget ? '، در محدودهٔ بودجهٔ شما' : ''}
                    </p>
                  )}
                  {key === 'other' && (
                    <p className="text-xs text-[var(--sf-color-muted)] sm:text-sm">
                      {numbers.format(otherCount)} پیشنهاد دیگر
                    </p>
                  )}
                </div>
                {key === 'other' && (
                  <Select
                    aria-label="مرتب‌سازی سایر پیشنهادها"
                    options={sortOptions}
                    value={pending?.sort ?? data.sort}
                    onValueChange={(value) => {
                      const sort = sortOptions.find((option) => option.value === value);
                      if (sort) onSort(sort.value);
                    }}
                    className="w-auto! min-w-32"
                  />
                )}
              </div>
              {key === 'other' && statusBySort && (
                <RequestStatus pending={pending} failure={failure} onRetry={onRequest} />
              )}
              <ul
                aria-label={key === 'best' ? 'محصولات پیشنهادی' : title}
                className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4 lg:gap-5"
              >
                {items.map((product, index) => (
                  <CatalogProductCard
                    key={product.id}
                    product={product}
                    variant="gift"
                    badge={
                      key === 'best' && index < 2 && product.reasons.length
                        ? 'پیشنهاد ویژهٔ شما'
                        : null
                    }
                    giftReason={recommendationReason(product)}
                    budgetVariantId={product.matchedVariantId}
                    showBudgetMatch={hasBudget}
                    onSelect={() => onProduct(product)}
                  />
                ))}
              </ul>
            </section>
          );
        })}

      {data && canLoadMore && (
        <div className="flex flex-col items-center gap-2">
          {statusByLoadMore && (
            <RequestStatus pending={pending} failure={failure} onRetry={onRequest} />
          )}
          {!(statusByLoadMore && failure) && (
            <Button
              variant="outline"
              className="w-full sm:w-auto sm:min-w-64"
              loading={statusByLoadMore && Boolean(pending)}
              disabled={Boolean(pending)}
              onClick={() => onRequest({ sort: data.sort, page: result.page + 1 })}
            >
              مشاهدهٔ همهٔ پیشنهادها
            </Button>
          )}
        </div>
      )}

      {!!result?.items.length && (
        <p className="text-xs text-[var(--sf-color-muted)]">
          قیمت و موجودی را در صفحهٔ محصول بررسی کنید.
        </p>
      )}
      <footer className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--sf-radius-md)] bg-[var(--sf-color-surface)] p-4 sm:px-6">
        <div className="space-y-1">
          <h2 className="text-base font-bold sm:text-lg">
            هنوز هدیهٔ موردنظرتان را پیدا نکرده‌اید؟
          </h2>
          <p className="text-xs leading-6 text-[var(--sf-color-muted)] sm:text-sm">
            با تغییر انتخاب‌ها می‌توانید پیشنهادهای دیگری ببینید.
          </p>
        </div>
        <div className="grid w-full gap-1 sm:w-auto">
          <Button onClick={() => onEdit(0)}>ویرایش انتخاب‌ها</Button>
          <ButtonLink href="/products" variant="ghost" className="underline underline-offset-4">
            مشاهدهٔ همهٔ محصولات فروشگاه
          </ButtonLink>
        </div>
      </footer>
    </div>
  );
}
