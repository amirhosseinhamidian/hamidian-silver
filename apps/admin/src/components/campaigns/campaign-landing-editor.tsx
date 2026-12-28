'use client';

import type { components } from '@hamidian/contracts';
import { useRouter } from 'next/navigation';
import { useEffect, useEffectEvent, useRef, useState, type FormEvent } from 'react';

import { Alert } from '@/components/ui/alert';
import { SiteMediaField } from '@/components/site-settings/site-media-field';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { DualCalendarPicker } from '@/components/ui/dual-calendar-picker';
import { Input, Textarea } from '@/components/ui/form-control';
import { FormField } from '@/components/ui/form-field';
import { MoneyInput } from '@/components/ui/money-input';
import { Select } from '@/components/ui/select';
import { campaignError } from '@/lib/campaigns/campaign-api-errors';
import {
  focusPlacementError,
  readPlacementErrors,
  validatePlacementFields,
  type PlacementErrors,
} from '@/lib/campaigns/campaign-placement-errors';
import { publicCampaignLandingPath } from '@/lib/campaigns/campaign-routes';
import type { CampaignDetail } from '@/lib/campaigns/campaign-model';
import { addCampaignSelection, useCampaignTaxonomy } from '@/lib/campaigns/campaign-selection';
import {
  formatAdminInteger,
  parseAdminMoneyInput,
  toAsciiDigits,
  toPersianDigits,
} from '@/lib/presentation/formatters';
import { CampaignCollectionPicker } from './campaign-collection-picker';
import {
  CampaignPlacementStyleFields,
  readCampaignPlacementStyle,
} from './campaign-placement-style-fields';
import { CampaignProductSearch } from './campaign-product-search';
import { CampaignTaxonomyPicker } from './campaign-taxonomy-picker';
import { useFestivalDraftChanges } from './festival-draft-guard';

type Draft = components['schemas']['CampaignLandingDraftDto'];
type Membership = components['schemas']['FestivalMembershipDto'];
type Editor = components['schemas']['CampaignLandingEditorDto'];
type AttributeMode = 'choices' | 'range';
type Slot = Draft['placements'][number]['slot'];
type PlacementMedia = components['schemas']['CampaignPlacementMediaDto'];
type MediaKey = 'media' | 'mobileMedia' | 'stillMedia';

const assetFields: ReadonlyArray<{ key: MediaKey; label: string }> = [
  { key: 'media', label: 'تصویر دسکتاپ' },
  { key: 'mobileMedia', label: 'تصویر موبایل' },
  { key: 'stillMedia', label: 'تصویر ثابت جایگزین GIF' },
];
const navigationEffects = [
  { value: 'SOLID', label: 'رنگ ثابت' },
  { value: 'GRADIENT', label: 'گرادیان ثابت' },
  { value: 'ANIMATED', label: 'گرادیان با حرکت کوتاه' },
] as const;

const slotLabels: Record<Slot, string> = {
  HOME: 'ردیف قدیمی صفحهٔ نخست (خارج از نمایش فروشگاه)',
  HOME_HERO: 'اسلایدر اصلی صفحهٔ نخست',
  CATALOG: 'کاتالوگ محصولات',
  CATEGORY: 'صفحهٔ دسته',
  PRODUCT: 'صفحهٔ محصول',
  COUNTDOWN: 'نوار سراسری شمارش معکوس',
  NAVIGATION: 'منوی بالای فروشگاه',
};
const slots = Object.keys(slotLabels) as Slot[];
const labels = {
  FILTERED: 'انتخاب پویا بر اساس قواعد کاتالوگ',
  MANUAL: 'فهرست ثابت محصولات انتخابی',
};
const seoOptions = [
  { value: 'TEMPORARY', label: 'صفحهٔ موقت' },
  { value: 'RECURRING', label: 'مناسبت تکرارشونده' },
];
const collectionOptions = Object.entries(labels).map(([value, label]) => ({ value, label }));
const membershipModes = [
  { value: 'ALL', label: 'همهٔ محصولات' },
  { value: 'MANUAL', label: 'انتخاب دستی' },
  { value: 'RULES', label: 'قواعد کاتالوگ' },
  { value: 'EXISTING', label: 'مجموعهٔ موجود' },
] as const;
const attributeOptions = [
  { value: 'choices', label: 'گزینه‌ای' },
  { value: 'range', label: 'بازهٔ عددی' },
];

function splitSlugs(value: string) {
  return [
    ...new Set(
      value
        .split(/[\n,،]/)
        .map((key) => key.trim())
        .filter(Boolean),
    ),
  ];
}

function readOptionalNumber(value: string) {
  if (!value) return undefined;
  const parsed = Number(toAsciiDigits(value).replace('٫', '.'));
  if (!Number.isFinite(parsed)) throw new Error('مقادیر عددی فیلترها را بررسی کنید.');
  return parsed;
}

function attributesFrom(filters?: Draft['filters']) {
  return (filters?.attributes ?? []).map((filter, key) => ({
    key,
    mode: (filter.values?.length ? 'choices' : 'range') as AttributeMode,
    filter,
  }));
}

export function CampaignLandingEditor({
  campaign,
  editor,
  canWrite,
  onPreviewChange,
  view = 'all',
  continueHref,
}: {
  campaign: CampaignDetail;
  editor: Editor;
  canWrite: boolean;
  onPreviewChange?: (draft: Draft | null) => void;
  view?: 'all' | 'collection' | 'details' | 'placements';
  continueHref?: string;
}) {
  const router = useRouter();
  const { changed, saved } = useFestivalDraftChanges();
  const draft = editor.landing;
  const editable = canWrite && campaign.status === 'DRAFT';
  const showDetails = view !== 'placements' && !(view === 'collection' && continueHref);
  const showCollection = view === 'all' || view === 'collection';
  const festivalV2 = campaign.kind === 'FESTIVAL' && campaign.activityVersion === 2;
  const festivalPath =
    campaign.kind === 'FESTIVAL'
      ? publicCampaignLandingPath(draft?.slug ?? campaign.slug)
      : undefined;
  const showPlacements = view === 'all' || view === 'placements';
  const title =
    view === 'placements'
      ? 'منو، اعلان و جایگاه‌ها'
      : view === 'details'
        ? 'اطلاعات لندینگ'
        : continueHref
          ? 'مجموعهٔ صفحهٔ جشنواره'
          : 'صفحه و مجموعهٔ کمپین';
  const [mode, setMode] = useState<Draft['collectionMode']>(draft?.collectionMode ?? 'FILTERED');
  const [membership, setMembership] = useState<Membership>(
    () =>
      draft?.festivalMembership ?? {
        mode: draft?.collectionMode === 'MANUAL' ? 'MANUAL' : 'ALL',
        stability: draft?.collectionMode === 'MANUAL' ? 'FIXED' : 'DYNAMIC',
        includeSlugs: draft?.manualProductSlugs ?? [],
        excludeSlugs: [],
        showOutOfStock: false,
      },
  );
  const [sourceName, setSourceName] = useState(editor.membershipSourceTitle ?? '');
  const showRules = festivalV2 ? membership.mode === 'RULES' : mode === 'FILTERED';
  const [filterDefaults, setFilterDefaults] = useState(draft?.filters);
  const [filterVersion, setFilterVersion] = useState(0);
  const [manualProducts, setManualProducts] = useState(draft?.manualProductSlugs ?? []);
  const [categories, setCategories] = useState(draft?.filters.categories ?? []);
  const [brands, setBrands] = useState(draft?.filters.brands ?? []);
  const taxonomy = useCampaignTaxonomy(showCollection || showPlacements);
  const [seoMode, setSeoMode] = useState<Draft['seoMode']>(draft?.seoMode ?? 'TEMPORARY');
  const [enabledSlots, setEnabledSlots] = useState<Slot[]>(
    draft?.placements.map(({ slot }) => slot) ?? [],
  );
  const [placementMedia, setPlacementMedia] = useState<Partial<Record<Slot, PlacementMedia>>>(() =>
    Object.fromEntries((editor.placementMedia ?? []).map((entry) => [entry.slot, entry])),
  );
  const [placementTargets, setPlacementTargets] = useState<Partial<Record<Slot, string>>>(() =>
    Object.fromEntries(
      (draft?.placements ?? []).flatMap(({ slot, targetSlug }) =>
        targetSlug ? [[slot, targetSlug]] : [],
      ),
    ),
  );
  const [altTexts, setAltTexts] = useState<Record<string, string>>({});
  const [uploads, setUploads] = useState<string[]>([]);
  function changeMedia(slot: Slot, key: MediaKey, media: PlacementMedia[MediaKey]) {
    changed();
    setPlacementMedia((current) => ({
      ...current,
      [slot]: {
        slot,
        media: null,
        mobileMedia: null,
        stillMedia: null,
        ...current[slot],
        [key]: media,
      },
    }));
  }
  const [attributeRows, setAttributeRows] = useState(() => attributesFrom(draft?.filters));
  const nextKey = useRef(attributeRows.length);
  const [busy, setBusy] = useState<'save' | 'preview' | null>(null);
  const [count, setCount] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [placementErrors, setPlacementErrors] = useState<PlacementErrors>({});
  const [stored, setStored] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const [formChanges, setFormChanges] = useState(0);
  const publishDraft = useEffectEvent(() => {
    if (!onPreviewChange) return;
    if (!editable) return onPreviewChange(draft);
    const form = formRef.current;
    if (!form || busy || uploads.length || !form.checkValidity()) return onPreviewChange(null);
    try {
      onPreviewChange(currentDraft(form));
    } catch {
      onPreviewChange(null);
    }
  });

  useEffect(() => {
    publishDraft();
  }, [
    attributeRows,
    brands,
    categories,
    draft,
    editable,
    enabledSlots,
    filterDefaults,
    formChanges,
    manualProducts,
    mode,
    membership,
    placementMedia,
    placementTargets,
    seoMode,
    uploads,
    busy,
    view,
  ]);

  function applyCollection(filters: Draft['filters']) {
    changed();
    const rows = attributesFrom(filters);
    setFilterDefaults(filters);
    setFilterVersion((version) => version + 1);
    setCategories(filters.categories ?? []);
    setBrands(filters.brands ?? []);
    setAttributeRows(rows);
    nextKey.current = rows.length;
    setCount(null);
  }

  function currentDraft(form: HTMLFormElement): Draft {
    const values = new FormData(form);
    const text = (field: string) => String(values.get(field) ?? '').trim();
    const minPriceToman = parseAdminMoneyInput(text('minPrice')) ?? undefined;
    const maxPriceToman = parseAdminMoneyInput(text('maxPrice')) ?? undefined;
    const filters: Draft['filters'] = {
      minimumQuantity: readOptionalNumber(text('minimumQuantity')) ?? 1,
    };
    if (showCollection && showRules) {
      Object.assign(filters, {
        categories,
        brands,
        minPriceToman,
        maxPriceToman,
        sort: filterDefaults?.sort,
        attributes: attributeRows.map(({ key, mode: attributeMode }) => ({
          code: text(`attribute-code-${key}`),
          ...(attributeMode === 'choices'
            ? { values: splitSlugs(text(`attribute-values-${key}`)) }
            : {
                min: readOptionalNumber(text(`attribute-min-${key}`)),
                max: readOptionalNumber(text(`attribute-max-${key}`)),
              }),
        })),
      });
    }
    const details = {
      title: showDetails ? text('title') : (draft?.title ?? campaign.name),
      story: showDetails ? text('story') : (draft?.story ?? campaign.message),
    };
    return {
      slug: draft?.slug ?? text('slug'),
      seoMode,
      ...details,
      collectionMode: showCollection
        ? festivalV2
          ? 'FILTERED'
          : mode
        : (draft?.collectionMode ?? mode),
      filters: showCollection ? filters : (draft?.filters ?? filters),
      ...(festivalV2
        ? { festivalMembership: showCollection ? membership : draft?.festivalMembership }
        : {}),
      manualProductSlugs:
        showCollection && festivalV2
          ? []
          : showCollection
            ? mode === 'MANUAL'
              ? manualProducts
              : []
            : (draft?.manualProductSlugs ?? []),
      placements: showPlacements
        ? enabledSlots.map((slot) => ({
            slot,
            priority: readOptionalNumber(text(`priority-${slot}`)) ?? 0,
            targetSlug: placementTargets[slot] || null,
            startsTehran: text(`start-${slot}`) || null,
            endsTehran: text(`end-${slot}`) || null,
            appearance:
              slot === 'NAVIGATION'
                ? {
                    navigationEffect: (
                      navigationEffects.find(({ value }) => value === text('navigation-effect')) ??
                      navigationEffects[0]
                    ).value,
                    ...readCampaignPlacementStyle(slot, text),
                  }
                : {
                    mediaId: placementMedia[slot]?.media?.id ?? null,
                    mobileMediaId: placementMedia[slot]?.mobileMedia?.id ?? null,
                    stillMediaId: placementMedia[slot]?.stillMedia?.id ?? null,
                    ...(slot !== 'HOME'
                      ? readCampaignPlacementStyle(slot, text, festivalPath)
                      : {}),
                    ...(slot === 'COUNTDOWN'
                      ? {
                          desktopHeight: readOptionalNumber(text('countdown-desktop-height')),
                          mobileHeight: readOptionalNumber(text('countdown-mobile-height')),
                        }
                      : {}),
                  },
          }))
        : (draft?.placements ?? []),
    };
  }

  async function submit(
    action: 'preview' | 'save',
    form?: HTMLFormElement | null,
    advance = false,
  ) {
    if (busy || uploads.length || (editable && !form)) return;
    if (editable && form && showPlacements) {
      const errors = validatePlacementFields(
        form,
        enabledSlots,
        campaign,
        Boolean(placementMedia.HOME_HERO?.media),
      );
      setPlacementErrors(errors);
      if (Object.keys(errors).length) {
        setError(null);
        focusPlacementError(form, errors);
        return;
      }
    }
    if (editable && !form?.reportValidity()) return;
    setBusy(action);
    setCount(null);
    setError(null);
    try {
      const body = editable && form ? currentDraft(form) : draft;
      if (!body) return;
      const endpoint = `/api/campaigns/${campaign.id}/landing`;
      const response = await fetch(action === 'preview' ? `${endpoint}/preview` : endpoint, {
        method: action === 'preview' ? 'POST' : 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          action === 'preview' ? body : { ...body, expectedRevision: editor.revision },
        ),
      });
      if (!response.ok) {
        if (form && showPlacements) {
          const { errors, message } = await readPlacementErrors(response, body.placements);
          setPlacementErrors(errors);
          if (Object.keys(errors).length) focusPlacementError(form, errors);
          else setError(message);
        } else setError(await campaignError(response));
        return;
      }
      if (action === 'preview') {
        const preview = (await response.json()) as { total: number };
        setCount(preview.total);
      } else {
        const canContinue = saved(advance);
        if (advance && continueHref && canContinue) router.push(continueHref);
        else setStored(true);
        router.refresh();
      }
    } catch (caught) {
      setError(
        caught instanceof Error && caught.message.startsWith('مقادیر')
          ? caught.message
          : 'اتصال برای انجام درخواست برقرار نشد.',
      );
    } finally {
      setBusy(null);
    }
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const advance = Boolean(
      continueHref &&
      (event.nativeEvent as SubmitEvent).submitter?.getAttribute('value') !== 'stay',
    );
    void submit('save', event.currentTarget, advance);
  }

  function changeMembership(values: Partial<Membership>) {
    changed();
    setCount(null);
    setMembership((current) => ({ ...current, ...values }));
  }

  if (!editable && !draft) {
    return (
      <Card title={title}>
        <p className="text-sm">برای این کمپین صفحه‌ای ثبت نشده است.</p>
      </Card>
    );
  }

  const countLabel =
    count === null
      ? null
      : count > 0
        ? `${formatAdminInteger(count)} ${festivalV2 && membership.showOutOfStock ? 'محصول برای نمایش' : 'محصول قابل فروش'} پیدا شد.`
        : festivalV2 && membership.showOutOfStock
          ? 'با عضویت فعلی محصولی برای نمایش وجود ندارد.'
          : 'با قواعد فعلی محصول قابل فروشی وجود ندارد.';

  if (!editable && draft) {
    return (
      <Card title={title}>
        <div className="grid gap-3 text-sm">
          <p>
            {draft.title} ·{' '}
            {membershipModes.find(({ value }) => value === draft.festivalMembership?.mode)?.label ??
              labels[draft.collectionMode]}
          </p>
          <p dir="ltr" className="w-fit break-all">
            /campaigns/{draft.slug}
          </p>
          <p className="whitespace-pre-line">{draft.story}</p>
          <p>
            {draft.placements.length
              ? draft.placements.map(({ slot }) => slotLabels[slot]).join('، ')
              : 'جایگاه بنر تنظیم نشده است.'}
          </p>
          {error && <Alert tone="danger">{error}</Alert>}
          {countLabel && <Alert tone={count ? 'success' : 'warning'}>{countLabel}</Alert>}
          <Button
            className="w-fit"
            variant="outline"
            loading={busy === 'preview'}
            onClick={() => void submit('preview')}
          >
            شمارش محصولات فعلی
          </Button>
        </div>
      </Card>
    );
  }

  return (
    <Card
      title={title}
      description={
        showCollection ? 'پیش از تأیید می‌توانید تعداد محصولات قابل فروش را ببینید.' : undefined
      }
    >
      <form
        ref={formRef}
        onSubmit={save}
        noValidate={showPlacements}
        className="space-y-4"
        onChange={(event) => {
          if (event.target instanceof HTMLElement && event.target.getAttribute('name')) changed();
          if (
            event.target instanceof HTMLElement &&
            Object.hasOwn(placementErrors, event.target.id)
          ) {
            const cleared = { ...placementErrors };
            delete cleared[event.target.id];
            setPlacementErrors(cleared);
          }
          setStored(false);
          setCount(null);
          if (onPreviewChange) setFormChanges((value) => value + 1);
        }}
      >
        <fieldset disabled={Boolean(busy)} className="grid min-w-0 gap-4 sm:grid-cols-2">
          {showDetails && (
            <>
              <FormField
                id="landing-slug"
                label="اسلاگ صفحه"
                hint="بعد از ذخیره ثابت است. برای مناسبت تکرارشونده می‌توان همین آدرس را در نوبت بعد استفاده کرد."
                required
              >
                {(control) => (
                  <Input
                    {...control}
                    name="slug"
                    dir="ltr"
                    pattern="[a-z0-9]+(?:-[a-z0-9]+)*"
                    maxLength={64}
                    defaultValue={draft?.slug ?? campaign.slug}
                    readOnly={Boolean(draft)}
                    required
                  />
                )}
              </FormField>
              <FormField id="landing-seo" label="نوع صفحه">
                {(control) => (
                  <Select
                    {...control}
                    value={seoMode}
                    disabled={Boolean(draft || busy)}
                    options={seoOptions}
                    onValueChange={(value) => setSeoMode(value as Draft['seoMode'])}
                  />
                )}
              </FormField>
              <FormField id="landing-title" label="عنوان صفحه" required className="sm:col-span-2">
                {(control) => (
                  <Input
                    {...control}
                    name="title"
                    defaultValue={draft?.title ?? campaign.name}
                    maxLength={150}
                    required
                  />
                )}
              </FormField>
              <FormField
                id="landing-story"
                label="داستان یا توضیح کمپین"
                required
                className="sm:col-span-2"
              >
                {(control) => (
                  <Textarea
                    {...control}
                    name="story"
                    maxLength={3000}
                    defaultValue={draft?.story ?? (view === 'collection' ? campaign.message : '')}
                    required
                  />
                )}
              </FormField>
            </>
          )}
          {showCollection && (
            <>
              {festivalV2 ? (
                <>
                  <FormField id="festival-membership" label="روش عضویت محصولات">
                    {(control) => (
                      <Select
                        {...control}
                        options={membershipModes}
                        value={membership.mode}
                        onValueChange={(value) => {
                          const next = value as Membership['mode'];
                          changeMembership({
                            mode: next,
                            sourceId: next === 'EXISTING' ? membership.sourceId : undefined,
                            ...(next === 'MANUAL' ? { stability: 'FIXED', excludeSlugs: [] } : {}),
                          });
                        }}
                      />
                    )}
                  </FormField>
                  <FormField id="festival-membership-stability" label="نوع گروه">
                    {(control) => (
                      <Select
                        {...control}
                        disabled={membership.mode === 'MANUAL'}
                        value={membership.stability}
                        options={[
                          { value: 'DYNAMIC', label: 'پویا بر اساس کاتالوگ' },
                          { value: 'FIXED', label: 'ثابت بر اساس محصولات هنگام ذخیره' },
                        ]}
                        onValueChange={(value) =>
                          changeMembership({ stability: value as Membership['stability'] })
                        }
                      />
                    )}
                  </FormField>
                  <label className="flex items-center gap-2 text-sm sm:col-span-2">
                    <input
                      type="checkbox"
                      checked={membership.showOutOfStock}
                      onChange={(event) =>
                        changeMembership({ showOutOfStock: event.currentTarget.checked })
                      }
                    />
                    نمایش محصولات ناموجود در فروشگاه
                  </label>
                  {membership.mode === 'EXISTING' && (
                    <div className="space-y-2 sm:col-span-2">
                      <CampaignCollectionPicker
                        festivalId={campaign.id}
                        selectedId={membership.sourceId}
                        onSelect={(option) => {
                          changeMembership({ sourceId: option.id });
                          setSourceName(option.name);
                        }}
                      />
                      {membership.sourceId && (
                        <p className="text-sm">
                          {sourceName || 'مجموعهٔ انتخاب‌شده ذخیره شده است.'}
                        </p>
                      )}
                    </div>
                  )}
                  <fieldset className="space-y-3 sm:col-span-2">
                    <legend>
                      {membership.mode === 'MANUAL' ? 'محصولات جشنواره' : 'افزودن دستی کنار گروه'}
                    </legend>
                    <CampaignProductSearch
                      taxonomy={taxonomy.data}
                      selected={membership.includeSlugs}
                      max={500}
                      onSelect={(slug) =>
                        changeMembership({
                          includeSlugs: addCampaignSelection(membership.includeSlugs, slug, 500),
                          excludeSlugs: membership.excludeSlugs.filter((item) => item !== slug),
                        })
                      }
                      onRemove={(slug) =>
                        changeMembership({
                          includeSlugs: membership.includeSlugs.filter((item) => item !== slug),
                        })
                      }
                    />
                  </fieldset>
                  {membership.mode !== 'MANUAL' && (
                    <fieldset className="space-y-3 sm:col-span-2">
                      <legend>مستثنی‌کردن محصولات</legend>
                      <CampaignProductSearch
                        taxonomy={taxonomy.data}
                        selected={membership.excludeSlugs}
                        max={500}
                        onSelect={(slug) =>
                          changeMembership({
                            excludeSlugs: addCampaignSelection(membership.excludeSlugs, slug, 500),
                            includeSlugs: membership.includeSlugs.filter((item) => item !== slug),
                          })
                        }
                        onRemove={(slug) =>
                          changeMembership({
                            excludeSlugs: membership.excludeSlugs.filter((item) => item !== slug),
                          })
                        }
                      />
                    </fieldset>
                  )}
                </>
              ) : (
                <FormField id="landing-mode" label="روش انتخاب محصولات">
                  {(control) => (
                    <Select
                      {...control}
                      value={mode}
                      disabled={Boolean(busy)}
                      options={collectionOptions}
                      onValueChange={(value) => {
                        changed();
                        setMode(value as Draft['collectionMode']);
                        setCount(null);
                      }}
                    />
                  )}
                </FormField>
              )}
              <FormField
                key={`stock-${filterVersion}`}
                id="landing-stock"
                label="حداقل موجودی قابل فروش"
                hint="از ۱ تا ۹۹۹"
              >
                {(control) => (
                  <Input
                    {...control}
                    name="minimumQuantity"
                    inputMode="numeric"
                    maxLength={3}
                    defaultValue={toPersianDigits(filterDefaults?.minimumQuantity ?? 1)}
                    required
                  />
                )}
              </FormField>
              {!festivalV2 && mode === 'MANUAL' ? (
                <div className="space-y-2 sm:col-span-2">
                  <p className="text-xs text-[var(--admin-color-muted)]">
                    محصولات به ترتیب انتخاب در فهرست ثابت ذخیره می‌شوند.
                  </p>
                  <CampaignProductSearch
                    selected={manualProducts}
                    campaignId={campaign.id}
                    withinCampaign
                    taxonomy={taxonomy.data}
                    max={48}
                    disabled={Boolean(busy)}
                    onSelect={(slug) => {
                      changed();
                      setManualProducts((current) => addCampaignSelection(current, slug, 48));
                      setCount(null);
                    }}
                    onRemove={(slug) => {
                      changed();
                      setManualProducts((current) => current.filter((item) => item !== slug));
                      setCount(null);
                    }}
                  />
                </div>
              ) : (
                showRules && (
                  <>
                    <div className="space-y-2 sm:col-span-2">
                      {!festivalV2 && (
                        <CampaignCollectionPicker
                          campaignId={campaign.id}
                          disabled={Boolean(busy)}
                          onApply={applyCollection}
                        />
                      )}
                      {taxonomy.loading && (
                        <p role="status" className="text-sm">
                          در حال دریافت دسته‌ها و برندها…
                        </p>
                      )}
                      {taxonomy.failed && (
                        <Alert tone="danger">
                          دریافت دسته‌ها و برندها ممکن نشد.{' '}
                          <Button size="sm" variant="outline" onClick={taxonomy.retry}>
                            تلاش دوباره
                          </Button>
                        </Alert>
                      )}
                    </div>
                    <CampaignTaxonomyPicker
                      taxonomy={taxonomy.data ?? { categories: [], brands: [] }}
                      kind="categories"
                      selected={categories}
                      onChange={(selected) => {
                        changed();
                        setCategories(selected);
                        setCount(null);
                      }}
                      max={16}
                      campaignId={campaign.id}
                      disabled={Boolean(busy)}
                    />
                    <CampaignTaxonomyPicker
                      taxonomy={taxonomy.data ?? { categories: [], brands: [] }}
                      kind="brands"
                      selected={brands}
                      campaignId={campaign.id}
                      onChange={(selected) => {
                        changed();
                        setBrands(selected);
                        setCount(null);
                      }}
                      max={16}
                      disabled={Boolean(busy)}
                    />
                    <FormField
                      key={`min-${filterVersion}`}
                      id="landing-min"
                      label="حداقل قیمت (تومان)"
                    >
                      {(control) => (
                        <MoneyInput
                          {...control}
                          name="minPrice"
                          defaultValue={filterDefaults?.minPriceToman}
                        />
                      )}
                    </FormField>
                    <FormField
                      key={`max-${filterVersion}`}
                      id="landing-max"
                      label="حداکثر قیمت (تومان)"
                    >
                      {(control) => (
                        <MoneyInput
                          {...control}
                          name="maxPrice"
                          defaultValue={filterDefaults?.maxPriceToman}
                        />
                      )}
                    </FormField>
                    <fieldset
                      key={filterVersion}
                      className="min-w-0 space-y-4 rounded-lg border border-[var(--admin-color-border)] p-3 sm:col-span-2"
                    >
                      <legend className="px-2 text-sm font-semibold">فیلتر ویژگی‌ها</legend>
                      {attributeRows.map(({ key, mode: attributeMode, filter }) => (
                        <div className="grid gap-3 sm:grid-cols-2" key={key}>
                          <FormField id={`attribute-code-${key}`} label="کد ویژگی" required>
                            {(control) => (
                              <Input
                                {...control}
                                name={control.id}
                                dir="ltr"
                                defaultValue={filter.code}
                                maxLength={64}
                                required
                              />
                            )}
                          </FormField>
                          <FormField id={`attribute-type-${key}`} label="نوع فیلتر">
                            {(control) => (
                              <Select
                                {...control}
                                options={attributeOptions}
                                value={attributeMode}
                                disabled={Boolean(busy)}
                                onValueChange={(value) => {
                                  changed();
                                  setAttributeRows((rows) =>
                                    rows.map((row) =>
                                      row.key === key
                                        ? { ...row, mode: value as AttributeMode }
                                        : row,
                                    ),
                                  );
                                  setCount(null);
                                }}
                              />
                            )}
                          </FormField>
                          {attributeMode === 'choices' ? (
                            <FormField
                              id={`attribute-values-${key}`}
                              label="کد گزینه‌ها"
                              hint="با ویرگول جدا کنید."
                              required
                            >
                              {(control) => (
                                <Input
                                  {...control}
                                  name={control.id}
                                  dir="ltr"
                                  defaultValue={filter.values?.join(', ')}
                                  required
                                />
                              )}
                            </FormField>
                          ) : (
                            <>
                              <FormField id={`attribute-min-${key}`} label="حداقل">
                                {(control) => (
                                  <Input
                                    {...control}
                                    name={control.id}
                                    defaultValue={filter.min}
                                    inputMode="decimal"
                                  />
                                )}
                              </FormField>
                              <FormField id={`attribute-max-${key}`} label="حداکثر">
                                {(control) => (
                                  <Input
                                    {...control}
                                    name={control.id}
                                    defaultValue={filter.max}
                                    inputMode="decimal"
                                  />
                                )}
                              </FormField>
                            </>
                          )}
                          <Button
                            className="w-fit"
                            variant="ghost"
                            onClick={() => {
                              changed();
                              setAttributeRows((rows) => rows.filter((row) => row.key !== key));
                              setCount(null);
                            }}
                          >
                            حذف ویژگی
                          </Button>
                        </div>
                      ))}
                      <Button
                        variant="outline"
                        disabled={attributeRows.length >= 8}
                        onClick={() => {
                          changed();
                          const key = nextKey.current++;
                          setAttributeRows((rows) => [
                            ...rows,
                            { key, mode: 'choices', filter: { code: '' } },
                          ]);
                          setCount(null);
                        }}
                      >
                        افزودن ویژگی
                      </Button>
                    </fieldset>
                  </>
                )
              )}
            </>
          )}
          {showPlacements && (
            <fieldset className="min-w-0 space-y-4 rounded-lg border border-[var(--admin-color-border)] p-3 sm:col-span-2">
              <legend className="px-2 text-sm font-semibold">منو، اعلان و جایگاه‌های بنر</legend>
              <p className="text-xs text-[var(--admin-color-muted)]">
                برای نمایش، گزینهٔ بنر را در پیش‌نویس اصلی کمپین هم فعال کنید. زمان‌های خالی از
                بازهٔ کمپین خوانده می‌شوند.
              </p>
              {slots.map((slot) => {
                const saved = draft?.placements.find((item) => item.slot === slot);
                if (
                  (slot === 'HOME' && !saved) ||
                  (slot === 'HOME_HERO' && campaign.kind !== 'FESTIVAL')
                )
                  return null;
                return (
                  <div key={slot} data-placement-slot={slot} className="grid gap-3">
                    <label className="flex items-center gap-2 text-sm font-semibold">
                      <input
                        type="checkbox"
                        checked={enabledSlots.includes(slot)}
                        onChange={(event) => {
                          changed();
                          const checked = event.currentTarget.checked;
                          setEnabledSlots((current) =>
                            checked ? [...current, slot] : current.filter((item) => item !== slot),
                          );
                        }}
                      />
                      {slotLabels[slot]}
                    </label>
                    {enabledSlots.includes(slot) && (
                      <div className="grid gap-3 sm:grid-cols-2">
                        {(slot === 'CATEGORY' || slot === 'PRODUCT') && (
                          <div
                            id={`${slot}-target`}
                            tabIndex={-1}
                            aria-invalid={Boolean(placementErrors[`${slot}-target`]) || undefined}
                            aria-describedby={
                              placementErrors[`${slot}-target`] ? `${slot}-target-error` : undefined
                            }
                            className="space-y-2 sm:col-span-2"
                          >
                            {placementErrors[`${slot}-target`] && (
                              <p
                                id={`${slot}-target-error`}
                                className="text-sm text-[var(--admin-color-danger)]"
                              >
                                {placementErrors[`${slot}-target`]}
                              </p>
                            )}
                            <p className="text-xs text-[var(--admin-color-muted)]">
                              بدون انتخاب مقصد، جایگاه برای همهٔ صفحات این نوع فعال است.
                            </p>
                            {slot === 'CATEGORY' ? (
                              <CampaignTaxonomyPicker
                                taxonomy={taxonomy.data ?? { categories: [], brands: [] }}
                                kind="categories"
                                selected={
                                  placementTargets.CATEGORY ? [placementTargets.CATEGORY] : []
                                }
                                onChange={(selection) => {
                                  changed();
                                  setPlacementTargets((current) => ({
                                    ...current,
                                    CATEGORY: selection[0],
                                  }));
                                }}
                                max={1}
                                categoryMode="direct"
                                disabled={Boolean(busy)}
                              />
                            ) : (
                              <CampaignProductSearch
                                selected={
                                  placementTargets.PRODUCT ? [placementTargets.PRODUCT] : []
                                }
                                taxonomy={taxonomy.data}
                                campaignId={campaign.id}
                                max={1}
                                disabled={Boolean(busy)}
                                onSelect={(slug) => {
                                  changed();
                                  setPlacementTargets((current) => ({ ...current, PRODUCT: slug }));
                                }}
                                onRemove={() => {
                                  changed();
                                  setPlacementTargets((current) => ({
                                    ...current,
                                    PRODUCT: undefined,
                                  }));
                                }}
                              />
                            )}
                          </div>
                        )}
                        <FormField
                          id={`priority-${slot}`}
                          label="اولویت"
                          hint="از ۰ تا ۱۰۰"
                          error={placementErrors[`priority-${slot}`]}
                        >
                          {(control) => (
                            <Input
                              {...control}
                              name={control.id}
                              inputMode="numeric"
                              defaultValue={saved?.priority ?? campaign.bannerPriority}
                            />
                          )}
                        </FormField>
                        <DualCalendarPicker
                          label="زمان آغاز جایگاه"
                          error={placementErrors[`start-${slot}`]}
                          name={`start-${slot}`}
                          defaultValue={saved?.startsTehran ?? ''}
                          onChange={changed}
                        />
                        <DualCalendarPicker
                          label="زمان پایان جایگاه"
                          error={placementErrors[`end-${slot}`]}
                          name={`end-${slot}`}
                          defaultValue={saved?.endsTehran ?? ''}
                          onChange={changed}
                        />
                        {slot === 'NAVIGATION' && (
                          <FormField
                            id="navigation-effect"
                            label="ظاهر پایهٔ منو"
                            error={placementErrors['navigation-effect']}
                          >
                            {(control) => (
                              <Select
                                {...control}
                                name={control.id}
                                options={navigationEffects}
                                defaultValue={saved?.appearance?.navigationEffect ?? 'SOLID'}
                              />
                            )}
                          </FormField>
                        )}
                        {slot !== 'HOME' && (
                          <CampaignPlacementStyleFields
                            slot={slot}
                            saved={saved?.appearance}
                            inheritByDefault={festivalV2 && !saved}
                            festivalPath={festivalPath}
                            errors={placementErrors}
                          />
                        )}
                        {slot === 'COUNTDOWN' && (
                          <>
                            {(
                              [
                                [
                                  'countdown-desktop-height',
                                  'حداقل ارتفاع دسکتاپ (پیکسل)',
                                  saved?.appearance?.desktopHeight,
                                ],
                                [
                                  'countdown-mobile-height',
                                  'حداقل ارتفاع موبایل (پیکسل)',
                                  saved?.appearance?.mobileHeight,
                                ],
                              ] as const
                            ).map(([id, label, value]) => (
                              <FormField
                                key={id}
                                id={id}
                                label={label}
                                hint="از ۴۸ تا ۳۲۰"
                                error={placementErrors[id]}
                              >
                                {(control) => (
                                  <Input
                                    {...control}
                                    name={control.id}
                                    type="number"
                                    min={48}
                                    max={320}
                                    defaultValue={value ?? undefined}
                                  />
                                )}
                              </FormField>
                            ))}
                            <p className="text-xs text-[var(--admin-color-muted)] sm:col-span-2">
                              با خالی گذاشتن متن و مسیر دکمه، تنظیم دکمهٔ کمپین یا پیوند لندینگ
                              استفاده می‌شود.
                            </p>
                          </>
                        )}
                        {slot !== 'NAVIGATION' &&
                          assetFields.map(({ key, label }) => {
                            const id = `${slot}-${key}`;
                            const media = placementMedia[slot]?.[key] ?? null;
                            const altText = altTexts[id] ?? media?.altText ?? '';
                            return (
                              <div key={key} className="space-y-2">
                                <FormField
                                  id={id}
                                  label={`متن جایگزین برای بارگذاری ${label}`}
                                  error={placementErrors[id]}
                                >
                                  {(control) => (
                                    <Input
                                      {...control}
                                      value={altText}
                                      maxLength={255}
                                      onChange={(event) => {
                                        const value = event.currentTarget.value;
                                        setAltTexts((current) => ({ ...current, [id]: value }));
                                      }}
                                    />
                                  )}
                                </FormField>
                                <SiteMediaField
                                  label={label}
                                  media={media}
                                  altText={altText}
                                  hint={
                                    key === 'stillMedia'
                                      ? 'در صورت استفاده از GIF، تصویر ثابت الزامی است.'
                                      : 'GIF حداکثر ۴ مگابایت یا تصویر ثابت'
                                  }
                                  allowCampaignGif={key !== 'stillMedia'}
                                  uploadUrl="/api/campaigns/media"
                                  onUploaded={(file) => changeMedia(slot, key, file)}
                                  onClear={() => changeMedia(slot, key, null)}
                                  onPendingChange={(pending) =>
                                    setUploads((current) =>
                                      pending
                                        ? [...current, id]
                                        : current.filter((item) => item !== id),
                                    )
                                  }
                                />
                              </div>
                            );
                          })}
                      </div>
                    )}
                  </div>
                );
              })}
            </fieldset>
          )}
        </fieldset>
        {error && <Alert tone="danger">{error}</Alert>}
        {countLabel && <Alert tone={count ? 'success' : 'warning'}>{countLabel}</Alert>}
        <div className="flex flex-wrap gap-2">
          <Button
            type="submit"
            loading={busy === 'save'}
            disabled={busy === 'preview' || uploads.length > 0}
          >
            {continueHref
              ? 'ذخیره و ادامه'
              : view === 'placements'
                ? 'ذخیرهٔ جایگاه‌ها'
                : view === 'details'
                  ? 'ذخیرهٔ لندینگ'
                  : 'ذخیرهٔ صفحه و مجموعه'}
          </Button>
          {continueHref && (
            <Button
              type="submit"
              value="stay"
              variant="outline"
              disabled={Boolean(busy) || uploads.length > 0}
            >
              ذخیرهٔ پیش‌نویس
            </Button>
          )}
          {showCollection && (
            <Button
              variant="outline"
              loading={busy === 'preview'}
              disabled={busy === 'save' || uploads.length > 0}
              onClick={() => void submit('preview', formRef.current)}
            >
              پیش‌نمایش تعداد محصولات
            </Button>
          )}
        </div>
        {stored && (
          <p role="status" className="text-sm">
            تنظیمات ذخیره شد.
          </p>
        )}
      </form>
    </Card>
  );
}
