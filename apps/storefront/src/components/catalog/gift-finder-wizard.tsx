'use client';

import Image from 'next/image';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { FiArrowLeft } from 'react-icons/fi';
import { Button } from '@/components/ui/button';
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
  GiftFinderResultsView,
  type GiftResultData,
  type GiftResultQuery,
  type GiftResultSearch,
  type GiftResultSort,
} from './gift-finder-results';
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

type SavedResults = {
  url: string;
  choices: GiftFinderChoices;
  budgetChoice?: GiftBudgetChoice;
  draft: GiftBudgetDraft;
  budgetExpanded: boolean;
  data: GiftResultData;
  scroll: number;
};

let lastProductVisit: SavedResults | undefined;

function saveResultsForBack(saved: SavedResults) {
  lastProductVisit = saved;
  const historyState = window.history.state;
  try {
    window.history.replaceState({ ...historyState, giftFinderReturn: saved }, '');
  } catch {
    // Keep an in-memory copy if a long list exceeds the browser's history-state limit.
    window.history.replaceState({ ...historyState, giftFinderReturn: true }, '');
  }
}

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
  const [search, setSearch] = useState<GiftResultSearch>({});
  const request = useRef<{ controller: AbortController; query: GiftResultQuery } | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const previousStep = useRef(step);
  const editTarget = useRef<GiftSummaryItem['target']>(undefined);
  const restoredScroll = useRef<number | null>(null);
  const band = typeof budgetChoice === 'number' ? budgetBands[budgetChoice] : undefined;
  const custom = budgetChoice === 'custom' ? giftBudgetBounds(draft) : undefined;
  const minimumBudget = band?.minToman ?? custom?.minimum ?? undefined;
  const maximumBudget = band?.maxToman ?? custom?.maximum ?? undefined;
  useEffect(() => {
    const savedState = window.history.state?.giftFinderReturn as SavedResults | true | undefined;
    const saved = savedState === true ? lastProductVisit : savedState;
    if (!saved || saved.url !== window.location.href) return;
    const frame = window.requestAnimationFrame(() => {
      restoredScroll.current = saved.scroll;
      setChoices(saved.choices);
      setBudgetChoice(saved.budgetChoice);
      setDraft(saved.draft);
      setBudgetExpanded(saved.budgetExpanded);
      setSearch({ data: saved.data });
      setReached(2);
      setStep(3);
    });
    return () => window.cancelAnimationFrame(frame);
  }, []);
  useEffect(() => () => request.current?.controller.abort(), []);
  useEffect(() => {
    if (previousStep.current === step) return;
    previousStep.current = step;
    const scroll = restoredScroll.current;
    if (scroll !== null) {
      restoredScroll.current = null;
      heading.current?.focus({ preventScroll: true });
      const frame = window.requestAnimationFrame(() =>
        window.scrollTo({ top: scroll, behavior: 'instant' }),
      );
      return () => window.cancelAnimationFrame(frame);
    }
    const target = editTarget.current;
    editTarget.current = undefined;
    (target ? document.getElementById(`gift-${target}-choices`) : heading.current)?.focus();
  }, [step]);

  function edit(next: number, target?: GiftSummaryItem['target']) {
    request.current?.controller.abort();
    request.current = null;
    setSearch({});
    if (step === 3 && window.history.state?.giftFinderReturn) {
      window.history.replaceState({ ...window.history.state, giftFinderReturn: null }, '');
    }
    editTarget.current = target;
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

  async function find(query: GiftResultQuery) {
    if (custom && !custom.valid) {
      edit(1);
      setBudgetExpanded(true);
      setBudgetError(true);
      return;
    }
    const { page, sort } = query;
    if (request.current?.query.page === page && request.current.query.sort === sort) return;
    request.current?.controller.abort();
    const controller = new AbortController();
    request.current = { controller, query };
    setSearch(({ data }) => ({ data, pending: query }));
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
          sort,
        }),
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      if (response.status === 400 || response.status === 404) {
        setSearch({
          failure: { kind: response.status === 400 ? 'invalid' : 'disabled', query },
        });
        return;
      }
      if (!response.ok) throw new Error('Gift finder results unavailable.');
      const next = (await response.json()) as GiftFinderResults;
      if (controller.signal.aborted) return;
      setSearch(({ data }) => {
        const previous = page > 1 && data?.sort === sort ? data.result.items : [];
        const items = new Map(previous.map((product) => [product.id, product]));
        for (const product of next.items)
          if (!items.has(product.id)) items.set(product.id, product);
        return { data: { sort, result: { ...next, items: [...items.values()] } } };
      });
    } catch {
      if (!controller.signal.aborted) {
        setSearch(({ data }) => ({ data, failure: { kind: 'error', query } }));
      }
    } finally {
      if (request.current?.controller === controller) request.current = null;
    }
  }

  function changeSort(sort: GiftResultSort) {
    if (sort === search.data?.sort) {
      request.current?.controller.abort();
      request.current = null;
      setSearch({ data: search.data });
      return;
    }
    void find({ page: 1, sort });
  }

  function editBudget(suggested?: number) {
    if (suggested !== undefined) {
      changeDraft({
        minimum: minimumBudget === undefined ? '' : giftBudgetNumber.format(minimumBudget),
        maximum: giftBudgetNumber.format(suggested),
      });
    }
    edit(1);
    if (suggested !== undefined) setBudgetExpanded(true);
  }

  function rememberProductVisit() {
    if (!search.data) return;
    saveResultsForBack({
      url: window.location.href,
      choices,
      budgetChoice,
      draft,
      budgetExpanded,
      data: search.data,
      scroll: window.scrollY,
    });
  }

  function advance(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (step === 1 && custom && !custom.valid) {
      setBudgetExpanded(true);
      setBudgetError(true);
      return;
    }
    if (step < 2) edit(step + 1);
    else void find({ page: 1, sort: 'relevance' });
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
  const selectedCategories = options.category.filter(({ value }) =>
    choices.categories?.includes(value),
  );
  const categoryLabels = selectedCategories.map(({ label }) => label);
  const styleLabels = options.style
    .filter(({ value }) => choices.styles?.includes(value))
    .map(({ label }) => label);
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
      target: 'occasion',
    },
    { title: 'بودجه', value: budgetLabel, step: 1 },
    {
      title: 'نوع هدیه',
      value:
        choices.categories?.length === 0 ? 'همهٔ دسته‌ها' : categoryLabels.join('، ') || undefined,
      values: categoryLabels,
      step: 2,
    },
    {
      title: 'سبک',
      value: choices.styles?.length === 0 ? 'همهٔ سبک‌ها' : styleLabels.join('، ') || undefined,
      values: styleLabels,
      step: 2,
      target: 'style',
    },
  ];
  if (step === 3) {
    return (
      <GiftFinderResultsView
        heading={heading}
        summary={summary}
        search={search}
        hasBudget={minimumBudget !== undefined || maximumBudget !== undefined}
        onEdit={edit}
        onReset={reset}
        onBudget={editBudget}
        onSort={changeSort}
        onRequest={(query) => void find(query)}
        onProduct={rememberProductVisit}
      />
    );
  }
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
                <div
                  id="gift-occasion-choices"
                  tabIndex={-1}
                  className="scroll-mt-24 border-t border-[var(--sf-color-border)] pt-4"
                >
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
                <div
                  id="gift-style-choices"
                  tabIndex={-1}
                  className="scroll-mt-24 border-t border-[var(--sf-color-border)] pt-4"
                >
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
    </div>
  );
}
