'use client';

import Image from 'next/image';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { FiArrowLeft } from 'react-icons/fi';
import { CatalogProductCard } from '@/components/catalog/catalog-product-card';
import { Button, ButtonLink } from '@/components/ui/button';
import {
  giftOccasionOptions,
  giftStyleOptions,
  maxGiftSelections,
  type GiftFinderChoices,
  type GiftFinderOptions,
  type GiftFinderResults,
  type ManagedGiftFinder,
} from '@/lib/catalog/gift-finder';
import { formatTomanPrice } from '@/lib/catalog/presentation';
import {
  GiftFinderBudget,
  emptyGiftBudget,
  giftBudgetBounds,
  giftBudgetNumber,
  type GiftBudgetChoice,
  type GiftBudgetDraft,
} from './gift-finder-budget';
import {
  GiftChoicesSummary,
  GiftOptionGrid,
  GiftStepProgress,
  type GiftSummaryItem,
} from './gift-finder-steps';

const stepTitles = ['برای چه کسی هدیه می‌خرید؟', 'بودجهٔ هدیه', 'نوع هدیه و سلیقه'] as const;
const noPreference = 'تفاوتی ندارد';
const noCategory = 'هنوز نمی‌دانم، همه را پیشنهاد بده';
const noStyle = 'مطمئن نیستم، همهٔ سبک‌ها را پیشنهاد بده';
const noBudget = 'بودجه مشخصی ندارم';

type Search =
  | { status: 'loading' | 'invalid' | 'disabled' | 'error'; page: number }
  | { status: 'ready'; page: number; result: GiftFinderResults };

function toggleChoice(values: readonly string[] = [], choice: string | null): string[] {
  if (choice === null) return [];
  if (values.includes(choice)) return values.filter((value) => value !== choice);
  return values.length < maxGiftSelections ? [...values, choice] : [...values];
}

function singleSelection(value: string | null | undefined) {
  return value === undefined ? undefined : value === null ? [] : [value];
}

export function GiftFinderWizard({
  options,
  budgetBands = [],
  priorities = [],
  initialChoices,
}: Readonly<{
  options: GiftFinderOptions;
  budgetBands?: ManagedGiftFinder['budgetBands'];
  priorities?: ManagedGiftFinder['priorities'];
  initialChoices?: GiftFinderChoices;
}>) {
  const [step, setStep] = useState(0);
  const [reached, setReached] = useState(0);
  const [choices, setChoices] = useState<GiftFinderChoices>(initialChoices ?? {});
  const [budgetChoice, setBudgetChoice] = useState<GiftBudgetChoice>();
  const [draft, setDraft] = useState<GiftBudgetDraft>(emptyGiftBudget);
  const [budgetExpanded, setBudgetExpanded] = useState(false);
  const [budgetError, setBudgetError] = useState(false);
  const [search, setSearch] = useState<Search>();
  const request = useRef<AbortController | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const previousStep = useRef(step);
  const band = typeof budgetChoice === 'number' ? budgetBands[budgetChoice] : undefined;
  const custom = budgetChoice === 'custom' ? giftBudgetBounds(draft) : undefined;
  const minimumBudget = band?.minToman ?? custom?.minimum ?? undefined;
  const maximumBudget = band?.maxToman ?? custom?.maximum ?? undefined;
  const result = search?.status === 'ready' ? search.result : null;

  useEffect(() => () => request.current?.abort(), []);
  useEffect(() => {
    if (previousStep.current !== step) heading.current?.focus();
    previousStep.current = step;
  }, [step]);

  function edit(next: number) {
    request.current?.abort();
    setSearch(undefined);
    setReached((visited) => Math.max(visited, next));
    setStep(next);
    setBudgetError(false);
    if (next === step) heading.current?.focus();
  }

  function reset() {
    setChoices({});
    setBudgetChoice(undefined);
    setDraft(emptyGiftBudget);
    setBudgetExpanded(false);
    setReached(0);
    edit(0);
  }

  function skipRecipient() {
    setChoices((previous) => ({ ...previous, recipient: undefined, occasion: undefined }));
    edit(1);
  }

  function chooseBudget(choice: GiftBudgetChoice) {
    setBudgetChoice(choice);
    setBudgetExpanded(choice === 'custom');
    setBudgetError(false);
  }

  function changeDraft(input: GiftBudgetDraft) {
    setDraft(input);
    setBudgetChoice('custom');
    setBudgetError(false);
  }

  function chooseCategory(value: string | null) {
    setChoices((previous) => {
      const categories = toggleChoice(previous.categories, value);
      const allowed = giftStyleOptions(options, categories);
      return {
        ...previous,
        categories,
        styles: previous.styles?.filter((style) =>
          allowed.some((option) => option.value === style),
        ),
      };
    });
  }

  async function find(page: number) {
    if (custom && !custom.valid) {
      edit(1);
      setBudgetExpanded(true);
      setBudgetError(true);
      return;
    }
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    if (step === 3) heading.current?.focus();
    setSearch({ status: 'loading', page });
    setStep(3);
    try {
      const response = await fetch('/api/catalog/gift-finder', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          recipient: choices.recipient ?? undefined,
          occasion: choices.occasion ?? undefined,
          categories: choices.categories,
          styles: choices.styles,
          budget: maximumBudget,
          minBudget: minimumBudget,
          page,
        }),
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      if (response.status === 400 || response.status === 404) {
        setSearch({ status: response.status === 400 ? 'invalid' : 'disabled', page });
        return;
      }
      if (!response.ok) throw new Error('Gift finder results unavailable.');
      const next = (await response.json()) as GiftFinderResults;
      if (!controller.signal.aborted) setSearch({ status: 'ready', page, result: next });
    } catch {
      if (!controller.signal.aborted) setSearch({ status: 'error', page });
    }
  }

  function advance(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (step === 1 && custom && !custom.valid) {
      setBudgetExpanded(true);
      setBudgetError(true);
      return;
    }
    if (step < 2) edit(step + 1);
    else void find(1);
  }

  const budgetLabel =
    band?.label ??
    (budgetChoice === 'open'
      ? noBudget
      : maximumBudget === undefined
        ? undefined
        : minimumBudget === undefined
          ? `تا ${formatTomanPrice(maximumBudget)}`
          : `${giftBudgetNumber.format(minimumBudget)} تا ${formatTomanPrice(maximumBudget)}`);
  const summary: GiftSummaryItem[] = [
    {
      title: 'گیرندهٔ هدیه',
      value:
        choices.recipient === null
          ? noPreference
          : options.recipient.find(({ value }) => value === choices.recipient)?.label,
      step: 0,
    },
    {
      title: 'مناسبت',
      value:
        choices.occasion === null
          ? noPreference
          : options.occasion.find(({ value }) => value === choices.occasion)?.label,
      step: 0,
    },
    { title: 'بودجه', value: budgetLabel, step: 1 },
    {
      title: 'نوع هدیه',
      value:
        choices.categories?.length === 0
          ? 'همهٔ دسته‌ها'
          : options.category
              .filter(({ value }) => choices.categories?.includes(value))
              .map(({ label }) => label)
              .join('، ') || undefined,
      step: 2,
    },
    {
      title: 'سبک',
      value:
        choices.styles?.length === 0
          ? 'همهٔ سبک‌ها'
          : options.style
              .filter(({ value }) => choices.styles?.includes(value))
              .map(({ label }) => label)
              .join('، ') || undefined,
      step: 2,
    },
  ];
  const selectedCategories = options.category.filter(({ value }) =>
    choices.categories?.includes(value),
  );
  const watchesOnly =
    selectedCategories.length > 0 && selectedCategories.every(({ watchCategory }) => watchCategory);
  const watchImage = selectedCategories.find(
    ({ mediaUrl, mediaMimeType }) => mediaUrl && mediaMimeType?.startsWith('image/'),
  );
  const availableStyles = giftStyleOptions(options, choices.categories).map((style) =>
    watchesOnly && !style.mediaUrl
      ? {
          ...style,
          watchCategory: true,
          mediaUrl: watchImage?.mediaUrl,
          mediaMimeType: watchImage?.mediaMimeType,
        }
      : watchesOnly
        ? { ...style, watchCategory: true }
        : style,
  );

  return (
    <div className="space-y-5 lg:space-y-6">
      <header
        className={
          step === 0
            ? 'relative flex min-h-32 items-center overflow-hidden rounded-[var(--sf-radius-md)] bg-[var(--sf-color-surface)] p-3 sm:min-h-40 sm:px-7 lg:min-h-46'
            : 'text-center'
        }
      >
        {step === 0 && (
          <div className="absolute inset-y-0 left-0 w-[43%] lg:w-1/2">
            <Image
              src="/images/gift-finder/gift-box.webp"
              alt=""
              fill
              unoptimized
              preload
              className="object-cover object-center [mask-image:linear-gradient(to_right,#000_60%,transparent_100%)] lg:object-[center_26%]"
            />
          </div>
        )}
        <div className={step === 0 ? 'relative min-w-0 max-w-[61%] lg:max-w-[56%]' : 'min-w-0'}>
          <h1 className="text-xs font-medium text-[var(--sf-color-muted)] sm:text-sm">
            راهنمای انتخاب هدیه
          </h1>
          {step === 0 && (
            <>
              <p className="mt-1 text-[1.05rem] font-bold leading-7 sm:text-2xl lg:text-3xl">
                هدیه‌ای پیدا کنید که به دل بنشیند
              </p>
              <p className="mt-1 text-xs leading-5 text-[var(--sf-color-muted)] sm:text-sm sm:leading-6">
                با چند انتخاب ساده، هدیهٔ مناسب عزیزانتان را پیدا کنید.
              </p>
            </>
          )}
        </div>
      </header>
      {step < 3 ? (
        <form
          noValidate
          onSubmit={advance}
          className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_17rem] lg:gap-8"
        >
          <div className="min-w-0 space-y-3">
            <GiftStepProgress step={step} reached={reached} onEdit={edit} />
            {step > 0 && (
              <div className="lg:hidden">
                <GiftChoicesSummary items={summary} onEdit={edit} onReset={reset} />
              </div>
            )}
            <div>
              <h2
                id="gift-step-title"
                ref={heading}
                tabIndex={-1}
                className="mb-3 scroll-mt-24 text-xl font-bold leading-8 sm:text-2xl"
              >
                {stepTitles[step]}
              </h2>
              {step === 0 ? (
                <div className="grid gap-5">
                  <GiftOptionGrid
                    title="گیرندهٔ هدیه"
                    options={options.recipient}
                    selected={singleSelection(choices.recipient)}
                    onChoice={(value) =>
                      setChoices((previous) => ({ ...previous, recipient: value }))
                    }
                    noPreference={noPreference}
                    kind="recipient"
                    hideLegend
                  />
                  <div className="border-t border-[var(--sf-color-border)] pt-4">
                    <GiftOptionGrid
                      title="به چه مناسبتی؟"
                      options={giftOccasionOptions(options.occasion, priorities, choices.recipient)}
                      selected={singleSelection(choices.occasion)}
                      onChoice={(value) =>
                        setChoices((previous) => ({ ...previous, occasion: value }))
                      }
                      noPreference={noPreference}
                      kind="occasion"
                      limit={10}
                      moreLabel="مشاهدهٔ مناسبت‌های بیشتر"
                    />
                  </div>
                </div>
              ) : step === 1 ? (
                <GiftFinderBudget
                  bands={budgetBands}
                  choice={budgetChoice}
                  draft={draft}
                  expanded={budgetExpanded}
                  showError={budgetError}
                  onChoose={chooseBudget}
                  onToggle={() => setBudgetExpanded((expanded) => !expanded)}
                  onDraft={changeDraft}
                />
              ) : (
                <div className="grid gap-5">
                  <GiftOptionGrid
                    title="چه نوع هدیه‌ای را ترجیح می‌دهید؟"
                    hint="می‌توانید یک یا چند گزینه انتخاب کنید."
                    options={options.category}
                    selected={choices.categories}
                    onChoice={chooseCategory}
                    noPreference={noCategory}
                    kind="image"
                    limit={8}
                    multiple
                  />
                  <div className="border-t border-[var(--sf-color-border)] pt-4">
                    <GiftOptionGrid
                      title="چه سبکی را بیشتر می‌پسندید؟"
                      options={availableStyles}
                      selected={choices.styles}
                      onChoice={(value) =>
                        setChoices((previous) => ({
                          ...previous,
                          styles: toggleChoice(previous.styles, value),
                        }))
                      }
                      noPreference={noStyle}
                      kind="image"
                      limit={8}
                      multiple
                    />
                  </div>
                </div>
              )}
            </div>
          </div>
          <div className="sticky bottom-0 z-30 -mx-4 min-w-0 border-t border-[var(--sf-color-border)] bg-[var(--sf-color-canvas)] px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] lg:top-24 lg:bottom-auto lg:mx-0 lg:space-y-3 lg:border-t-0 lg:p-0">
            <div className="hidden lg:block">
              <GiftChoicesSummary items={summary} onEdit={edit} onReset={reset} />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {step > 0 && (
                <Button variant="outline" onClick={() => edit(step - 1)}>
                  بازگشت
                </Button>
              )}
              {step === 0 && (
                <Button
                  variant="ghost"
                  className="order-1 basis-full text-[var(--sf-color-muted)] lg:order-none lg:basis-auto"
                  aria-label="عبور از این مرحله"
                  onClick={skipRecipient}
                >
                  عبور
                </Button>
              )}
              <Button type="submit" className="min-w-0 flex-1">
                {step < 2 ? 'ادامه' : 'دیدن پیشنهادها'}
                {step > 0 && <FiArrowLeft aria-hidden="true" />}
              </Button>
            </div>
          </div>
        </form>
      ) : (
        <>
          <section
            aria-labelledby="gift-step-title"
            className="space-y-4 rounded-[var(--sf-radius-md)] border border-[var(--sf-color-border)] p-4 sm:p-6"
          >
            <h2
              id="gift-step-title"
              ref={heading}
              tabIndex={-1}
              className="scroll-mt-24 text-xl font-bold"
            >
              پیشنهادهای هدیه
            </h2>
            <dl className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
              {summary.map(
                ({ title, value }) =>
                  value && (
                    <div key={title}>
                      <dt className="text-xs text-[var(--sf-color-muted)]">{title}</dt>
                      <dd>{value}</dd>
                    </div>
                  ),
              )}
            </dl>
            {search?.status === 'loading' && <p role="status">در حال بررسی قیمت و موجودی…</p>}
            {search?.status === 'invalid' && (
              <p role="alert">یکی از انتخاب‌ها دیگر معتبر نیست. ترجیحات را بررسی کنید.</p>
            )}
            {search?.status === 'disabled' && (
              <p role="status">راهنمای انتخاب هدیه در حال حاضر در دسترس نیست.</p>
            )}
            {search?.status === 'error' && (
              <div className="space-y-3">
                <p role="alert">دریافت پیشنهادها انجام نشد.</p>
                <Button variant="outline" onClick={() => void find(search.page)}>
                  تلاش دوباره
                </Button>
              </div>
            )}
            {result?.items.length === 0 && (
              <p role="status" className="text-sm leading-7">
                {result.suggestedBudget
                  ? `در این بودجه گزینه‌ای پیدا نشد. کمترین قیمتِ موجود بالاتر از سقف بودجه ${formatTomanPrice(result.suggestedBudget)} است.`
                  : 'در محدودهٔ انتخابی محصول قابل خریدی پیدا نشد. می‌توانید بودجه یا نوع محصول را تغییر دهید.'}
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              <Button
                variant="outline"
                onClick={() => {
                  if (result?.suggestedBudget) {
                    changeDraft({
                      minimum:
                        minimumBudget === undefined ? '' : giftBudgetNumber.format(minimumBudget),
                      maximum: giftBudgetNumber.format(result.suggestedBudget),
                    });
                    setBudgetExpanded(true);
                  }
                  edit(1);
                }}
              >
                {result?.suggestedBudget ? 'افزایش بودجه' : 'تغییر بودجه'}
              </Button>
              {result?.items.length === 0 && Boolean(choices.categories?.length) && (
                <Button variant="outline" onClick={() => edit(2)}>
                  تغییر نوع محصول
                </Button>
              )}
              <Button variant="outline" onClick={() => edit(0)}>
                تغییر ترجیحات
              </Button>
            </div>
          </section>
          {!!result?.items.length && (
            <ul
              aria-label="محصولات پیشنهادی"
              className="grid grid-cols-2 gap-x-2 gap-y-6 md:grid-cols-3 lg:grid-cols-4"
            >
              {result.items.map((product) => (
                <CatalogProductCard
                  key={product.id}
                  product={product}
                  budgetVariantId={product.matchedVariantId}
                  showBudgetMatch={Boolean(minimumBudget || maximumBudget)}
                />
              ))}
            </ul>
          )}
          {search?.status === 'ready' && (search.page > 1 || search.result.totalPages > 1) && (
            <nav aria-label="صفحه‌بندی پیشنهادها" className="flex flex-wrap gap-2">
              {search.page > 1 && (
                <Button variant="outline" onClick={() => void find(search.page - 1)}>
                  صفحهٔ قبل
                </Button>
              )}
              {search.page < search.result.totalPages && (
                <Button variant="outline" onClick={() => void find(search.page + 1)}>
                  صفحهٔ بعد
                </Button>
              )}
            </nav>
          )}
          <ButtonLink href="/products" variant="text">
            مشاهدهٔ همهٔ محصولات
          </ButtonLink>
        </>
      )}
    </div>
  );
}
