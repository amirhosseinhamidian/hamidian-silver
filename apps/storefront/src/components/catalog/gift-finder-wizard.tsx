'use client';

import Image from 'next/image';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type FormEvent,
  type ReactNode,
} from 'react';
import {
  analyticsConsentSince,
  subscribeToAnalyticsConsent,
} from '@/lib/analytics/analytics-consent';
import {
  measuredGiftBudget,
  trackGiftEvent,
  trackGiftProducts,
  type GiftEntryContext,
} from '@/lib/analytics/gift-measurement';
import { FiArrowLeft, FiGift } from 'react-icons/fi';
import { StorefrontImage } from '@/components/media/storefront-image';
import { Button } from '@/components/ui/button';
import {
  giftOccasionOptions,
  giftEntryHref,
  giftFinderPageTitle,
  giftStyleOptions,
  maxGiftSelections,
  type GiftFinderChoices,
  type GiftFinderOptions,
  type GiftFinderResults,
  type GiftPreset,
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
const firstResults: GiftResultQuery = { page: 1, sort: 'relevance' };

type GiftBudgetBand = ManagedGiftFinder['budgetBands'][number];
const noBudgetBands: readonly GiftBudgetBand[] = [];
const measuredSteps = [1, 2, 3] as const;

type SearchChoices = {
  choices: GiftFinderChoices;
  presetTitle?: string;
  budgetChoice?: GiftBudgetChoice;
  band?: GiftBudgetBand;
  draft: GiftBudgetDraft;
  budgetExpanded: boolean;
};

type SavedSearch = SearchChoices & {
  routeKey: string;
  sort?: GiftResultSort;
  visitId?: string;
};

let lastProductVisit:
  | {
      id: string;
      data: GiftResultData;
      scroll: number;
    }
  | undefined;
let productVisits = 0;

function saveSearch(saved: SavedSearch | null) {
  window.history.replaceState({ ...window.history.state, giftFinderSearch: saved }, '');
}

function toggleChoice(values: readonly string[] = [], choice: string | null): string[] {
  if (choice === null) return [];
  if (values.includes(choice)) return values.filter((value) => value !== choice);
  return values.length < maxGiftSelections ? [...values, choice] : [...values];
}

function singleSelection(value: string | null | undefined) {
  return value === undefined ? undefined : value === null ? [] : [value];
}

function presetBudgetDraft(preset?: GiftPreset): GiftBudgetDraft {
  return preset?.maxToman
    ? {
        minimum: preset.minToman ? giftBudgetNumber.format(preset.minToman) : '',
        maximum: giftBudgetNumber.format(preset.maxToman),
      }
    : emptyGiftBudget;
}

export function GiftFinderWizard({
  options,
  budgetBands = noBudgetBands,
  priorities = [],
  initialChoices,
  initialPreset,
  openPresetResults = false,
  presets = [],
  collection,
  routeKey = '',
  breadcrumbs,
  catalogLinks,
  entrySource = 'direct',
}: Readonly<{
  options: GiftFinderOptions;
  budgetBands?: readonly GiftBudgetBand[];
  priorities?: ManagedGiftFinder['priorities'];
  initialChoices?: GiftFinderChoices;
  initialPreset?: GiftPreset;
  openPresetResults?: boolean;
  presets?: readonly GiftPreset[];
  collection?: string;
  routeKey?: string;
  breadcrumbs?: ReactNode;
  catalogLinks?: ReactNode;
  entrySource?: GiftEntryContext['entrySource'];
}>) {
  const [step, setStep] = useState(openPresetResults ? 3 : 0);
  const [reached, setReached] = useState(openPresetResults ? 2 : 0);
  const [choices, setChoices] = useState<GiftFinderChoices>(initialChoices ?? {});
  const [presetTitle, setPresetTitle] = useState(initialPreset?.title);
  const [budgetChoice, setBudgetChoice] = useState<GiftBudgetChoice>(
    initialPreset?.maxToman ? 'custom' : undefined,
  );
  const [draft, setDraft] = useState(() => presetBudgetDraft(initialPreset));
  const [budgetExpanded, setBudgetExpanded] = useState(Boolean(initialPreset?.maxToman));
  const [retainedBand, setRetainedBand] = useState<GiftBudgetBand>();
  const [budgetError, setBudgetError] = useState(false);
  const [search, setSearch] = useState<GiftResultSearch>(
    openPresetResults ? { pending: firstResults } : {},
  );
  const request = useRef<{ controller: AbortController; query: GiftResultQuery } | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const previousStep = useRef(step);
  const editTarget = useRef<GiftSummaryItem['target']>(undefined);
  const restoredScroll = useRef<number | null>(null);
  const availableBands = retainedBand ? [...budgetBands, retainedBand] : budgetBands;
  const band = typeof budgetChoice === 'number' ? availableBands[budgetChoice] : undefined;
  const custom = budgetChoice === 'custom' ? giftBudgetBounds(draft) : undefined;
  const minimumBudget = band?.minToman ?? custom?.minimum ?? undefined;
  const maximumBudget = band?.maxToman ?? custom?.maximum ?? undefined;
  const preset = initialPreset?.slug;
  const consent = useSyncExternalStore(
    subscribeToAnalyticsConsent,
    analyticsConsentSince,
    () => null,
  );
  useEffect(() => {
    const visible = measuredSteps[step];
    if (consent !== null && visible) {
      trackGiftEvent('gift_step_view', { entrySource, preset }, { step: visible });
    }
  }, [consent, entrySource, preset, step]);

  function start() {
    trackGiftEvent('gift_start', { entrySource, preset });
  }

  function completeStep() {
    const current = measuredSteps[step];
    if (current) trackGiftEvent('gift_step_done', { entrySource, preset }, { step: current });
  }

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
    if (step === 3) {
      trackGiftEvent('gift_edit', { entrySource, preset });
      saveSearch(openPresetResults ? { ...currentChoices, routeKey } : null);
    }
    editTarget.current = target;
    setReached((visited) => Math.max(visited, next));
    setStep(next);
    setBudgetError(false);
    if (next === step) heading.current?.focus();
  }

  function reset() {
    setPresetTitle(undefined);
    setChoices({});
    setBudgetChoice(undefined);
    setDraft(emptyGiftBudget);
    setBudgetExpanded(false);
    setRetainedBand(undefined);
    setReached(0);
    edit(0);
    if (openPresetResults)
      saveSearch({ routeKey, choices: {}, draft: emptyGiftBudget, budgetExpanded: false });
  }

  function reapplyInitialPreset() {
    setPresetTitle(initialPreset?.title);
    setChoices(initialChoices ?? {});
    setDraft(presetBudgetDraft(initialPreset));
    chooseBudget(initialPreset?.maxToman ? 'custom' : undefined);
    heading.current?.focus();
  }

  function skipRecipient() {
    start();
    completeStep();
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

  const requestResults = useCallback(
    async (query: GiftResultQuery, input: SearchChoices) => {
      const { page, sort } = query;
      if (request.current?.query.page === page && request.current.query.sort === sort) return;
      request.current?.controller.abort();
      const controller = new AbortController();
      request.current = { controller, query };
      setSearch(({ data }) => ({ data, pending: query }));
      setStep(3);
      const { choices, band, budgetChoice, draft } = input;
      const custom = budgetChoice === 'custom' ? giftBudgetBounds(draft) : undefined;
      const budget = band?.maxToman ?? custom?.maximum ?? undefined;
      if (page === 1) trackGiftEvent('gift_start', { entrySource, preset });
      try {
        const response = await fetch('/api/catalog/gift-finder', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            recipient: choices.recipient ?? undefined,
            occasion: choices.occasion ?? undefined,
            categories: choices.categories,
            styles: choices.styles,
            budget,
            minBudget: band?.minToman ?? custom?.minimum ?? undefined,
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
        if (page === 1) {
          const categoryIds = options.category.flatMap(({ value, categoryId }) =>
            categoryId && choices.categories?.includes(value) ? [categoryId] : [],
          );
          trackGiftEvent(
            'gift_results',
            { entrySource, preset },
            {
              empty: next.items.length === 0,
              recipient: choices.recipient ?? undefined,
              occasion: choices.occasion ?? undefined,
              categoryIds,
              styles: choices.styles,
              budgetBand: measuredGiftBudget(budget),
            },
          );
        }
        if (next.items.length) {
          trackGiftProducts(
            'view_item_list',
            { entrySource, preset },
            next.items.map((item) => ({
              productId: item.slug,
              variantId: item.matchedVariantId ?? undefined,
            })),
          );
        }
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
    },
    [entrySource, options.category, preset],
  );

  useEffect(() => {
    if (!openPresetResults && window.history.state?.giftFinderSearch?.routeKey !== routeKey) return;
    const frame = window.requestAnimationFrame(() => {
      const saved = window.history.state?.giftFinderSearch as SavedSearch | null | undefined;
      if (!saved || saved.routeKey !== routeKey) {
        if (!openPresetResults || !initialPreset) return;
        const presetSearch: SearchChoices = {
          choices: initialChoices ?? {},
          presetTitle: initialPreset.title,
          budgetChoice: initialPreset.maxToman ? 'custom' : undefined,
          draft: presetBudgetDraft(initialPreset),
          budgetExpanded: Boolean(initialPreset.maxToman),
        };
        saveSearch({ ...presetSearch, routeKey, sort: firstResults.sort });
        void requestResults(firstResults, presetSearch);
        return;
      }
      setChoices(saved.choices);
      setPresetTitle(saved.presetTitle);
      setDraft(saved.draft);
      setBudgetExpanded(saved.budgetExpanded);
      const savedBand = saved.band;
      if (savedBand) {
        const index = budgetBands.findIndex(
          (band) => band.minToman === savedBand.minToman && band.maxToman === savedBand.maxToman,
        );
        setRetainedBand(index === -1 ? savedBand : undefined);
        setBudgetChoice(index === -1 ? budgetBands.length : index);
      } else {
        setRetainedBand(undefined);
        setBudgetChoice(saved.budgetChoice);
      }
      if (!saved.sort) {
        setSearch({});
        setReached(0);
        setStep(0);
        return;
      }
      setReached(2);
      if (lastProductVisit && lastProductVisit.id === saved.visitId) {
        restoredScroll.current = lastProductVisit.scroll;
        setSearch({ data: lastProductVisit.data });
        setStep(3);
      } else {
        void requestResults({ page: 1, sort: saved.sort }, saved);
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, [budgetBands, initialChoices, initialPreset, openPresetResults, requestResults, routeKey]);

  const currentChoices: SearchChoices = {
    choices,
    presetTitle,
    budgetChoice,
    draft,
    budgetExpanded,
    band,
  };

  function find(query: GiftResultQuery) {
    if (custom && !custom.valid) {
      edit(1);
      setBudgetExpanded(true);
      setBudgetError(true);
      return;
    }
    if (query.page === 1) saveSearch({ ...currentChoices, routeKey, sort: query.sort });
    void requestResults(query, currentChoices);
  }

  function changeSort(sort: GiftResultSort) {
    if (sort === search.data?.sort) {
      request.current?.controller.abort();
      request.current = null;
      saveSearch({ ...currentChoices, routeKey, sort });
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

  function rememberProductVisit(product: GiftFinderResults['items'][number]) {
    if (!search.data) return;
    trackGiftProducts(
      'select_item',
      { entrySource, preset },
      [{ productId: product.slug, variantId: product.matchedVariantId ?? undefined }],
      product.id,
    );
    const id = `${window.performance.timeOrigin}:${++productVisits}`;
    lastProductVisit = { id, data: search.data, scroll: window.scrollY };
    saveSearch({ ...currentChoices, routeKey, sort: search.data.sort, visitId: id });
  }

  function advance(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (step === 1 && custom && !custom.valid) {
      setBudgetExpanded(true);
      setBudgetError(true);
      return;
    }
    start();
    completeStep();
    if (step < 2) edit(step + 1);
    else void find(firstResults);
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
        presetTitle={openPresetResults ? presetTitle : undefined}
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
      {step === 0 && breadcrumbs}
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
          {step === 0 ? (
            <>
              <h1 className="text-[1.05rem] font-bold leading-7 sm:text-2xl lg:text-3xl">
                {giftFinderPageTitle}
              </h1>
              <p className="mt-1 text-xs leading-5 text-[var(--sf-color-muted)] sm:text-sm sm:leading-6">
                گیرنده و مناسبت را مشخص کنید، بودجه را تعیین کنید و نوع زیورآلات و سبک دلخواه‌تان را
                انتخاب کنید.
              </p>
            </>
          ) : (
            <h1 className="text-xs font-medium text-[var(--sf-color-muted)] sm:text-sm">
              راهنمای انتخاب هدیه
            </h1>
          )}
        </div>
      </header>
      {step === 0 &&
        (presetTitle ? (
          <p className="rounded-[var(--sf-radius-md)] bg-[var(--sf-color-surface)] px-4 py-3 text-sm leading-7">
            انتخاب‌های «{presetTitle}» از قبل وارد شده‌اند. می‌توانید آن‌ها را تغییر دهید.
          </p>
        ) : (
          presets.length > 0 && (
            <section aria-labelledby="gift-quick-routes" className="space-y-2">
              <h2 id="gift-quick-routes" className="text-sm font-bold">
                مسیرهای سریع انتخاب هدیه
              </h2>
              {/* A fresh document keeps metadata from the previous preset out of the page. */}
              <ul className="flex flex-wrap gap-2">
                {presets.map(({ slug, title, media }) => (
                  <li key={slug} className="max-w-full">
                    <a
                      href={giftEntryHref('quick-route', slug, collection)}
                      onClick={
                        slug === initialPreset?.slug
                          ? (event) => {
                              if (
                                event.defaultPrevented ||
                                event.button !== 0 ||
                                event.metaKey ||
                                event.ctrlKey ||
                                event.shiftKey ||
                                event.altKey
                              ) {
                                return;
                              }
                              event.preventDefault();
                              reapplyInitialPreset();
                            }
                          : undefined
                      }
                      className="flex min-h-11 items-center gap-2 rounded-[var(--sf-radius-md)] border border-[var(--sf-color-border)] px-3 py-1 text-sm hover:border-[var(--sf-color-ink)]"
                    >
                      {media?.url ? (
                        <StorefrontImage
                          src={media.url}
                          alt=""
                          width={64}
                          height={64}
                          sizes="32px"
                          className="size-8 shrink-0 rounded object-cover"
                        />
                      ) : (
                        <FiGift aria-hidden="true" className="size-4 shrink-0" />
                      )}
                      <span className="wrap-anywhere">{title}</span>
                    </a>
                  </li>
                ))}
              </ul>
            </section>
          )
        ))}
      <form
        noValidate
        onSubmit={advance}
        onClickCapture={(event) => {
          if (event.target instanceof Element && event.target.closest('button')) start();
        }}
        onChangeCapture={start}
        className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_17rem] lg:gap-8"
      >
        <div className="min-w-0 space-y-3">
          <GiftStepProgress step={step} reached={reached} onEdit={edit} />
          {(step > 0 || presetTitle) && (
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
                bands={availableBands}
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
      {step === 0 && catalogLinks}
    </div>
  );
}
