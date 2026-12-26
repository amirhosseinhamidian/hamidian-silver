'use client';

import type { components } from '@hamidian/contracts';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button, ButtonLink } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Dialog, DialogContent, DialogTrigger } from '@/components/ui/dialog';
import { Input } from '@/components/ui/form-control';
import { Select } from '@/components/ui/select';
import { campaignError } from '@/lib/campaigns/campaign-api-errors';
import { festivalThemesPath } from '@/lib/campaigns/campaign-routes';
import { useCampaignTaxonomy } from '@/lib/campaigns/campaign-selection';
import { toAsciiDigits } from '@/lib/presentation/formatters';
import { useFestivalDraftChanges } from './festival-draft-guard';
import { FestivalSectionEditor } from './festival-section-editor';
import { FestivalSectionDesigner } from './festival-section-designer';
import { festivalSectionId, newFestivalSection } from './festival-section-cards';
import { FestivalThemeBrowser } from './festival-theme-browser';
import { FestivalThemeEditor, useFestivalThemeContrast } from './festival-theme-editor';
import { FestivalThemePreview, neutralFestivalTheme } from './festival-theme-fields';

type Editor = components['schemas']['FestivalDesignEditorDto'];
type Design = components['schemas']['FestivalDesignDto'];
type Section = components['schemas']['FestivalSectionDto'];
type Media = components['schemas']['CampaignMediaDto'];
type Theme = Design['theme'];
type Landing = components['schemas']['CampaignLandingEditorDto']['landing'];
type Preview = components['schemas']['FestivalPreviewDto'];

const defaults = (['HERO', 'COUNTDOWN', 'INTRO', 'PRODUCTS'] as const).map((kind) =>
  newFestivalSection(kind),
);
const selectStyle = 'min-h-10 min-w-0 rounded-md border border-[var(--admin-color-border)] px-2';

export function initialFestivalDesign(editor: Editor): Design {
  return (
    editor.design ?? {
      schemaVersion: 1,
      theme: neutralFestivalTheme,
      sections: defaults,
    }
  );
}

export function FestivalDesigner({
  campaignId,
  editor,
  editable,
  onPreviewChange,
  continueHref,
  storefrontPreview,
  previewLanding,
  view = 'all',
}: {
  campaignId: string;
  editor: Editor;
  editable: boolean;
  onPreviewChange?: (draft: Design | null) => void;
  continueHref?: string;
  storefrontPreview?: ReactNode;
  previewLanding?: Landing;
  view?: 'all' | 'theme' | 'sections';
}) {
  const router = useRouter();
  const { changed, saved } = useFestivalDraftChanges();
  const showTheme = view !== 'sections';
  const showSections = view !== 'theme';
  const taxonomy = useCampaignTaxonomy(showSections);
  const [design, setDesign] = useState(() => initialFestivalDesign(editor));
  const [assets, setAssets] = useState<Readonly<Record<string, Media>>>(() =>
    Object.fromEntries(editor.media.map((asset) => [asset.id, asset])),
  );
  const [saveToLibrary, setSaveToLibrary] = useState(false);
  const [saveThemeAs, setSaveThemeAs] = useState('');
  const [themePickerOpen, setThemePickerOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState(false);
  const [contentCheck, setContentCheck] = useState<{
    draft: Design;
    landing: Landing;
    emptyIds: string[];
    error?: string;
  }>();
  const [uploads, setUploads] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState('');
  const [revisionToRestore, setRevisionToRestore] = useState('');
  const [selectedSectionId, setSelectedSectionId] = useState<string>();
  const [sectionSettingsOpen, setSectionSettingsOpen] = useState(true);
  const contrast = useFestivalThemeContrast(showTheme && editable ? design.theme : null);
  const contrastBlocked = contrast.data?.issues?.some(({ severity }) => severity === 'BLOCKER');
  const formRef = useRef<HTMLFormElement>(null);
  const endpoint = `/api/campaigns/${campaignId}/design`;
  const currentContentCheck =
    contentCheck?.draft === design && contentCheck.landing === previewLanding
      ? contentCheck
      : undefined;

  useEffect(() => {
    onPreviewChange?.(uploads ? null : design);
  }, [design, onPreviewChange, uploads]);

  function setTheme(theme: Theme) {
    changed();
    setDesign((current) => ({ ...current, theme }));
  }
  function setSections(sections: Section[]) {
    changed();
    setDesign((current) => ({ ...current, sections }));
  }

  function setSection(next: Section) {
    changed();
    setDesign((current) => ({
      ...current,
      sections: current.sections.map((section) =>
        festivalSectionId(section) === festivalSectionId(next) ? next : section,
      ),
    }));
  }

  function setProductFallback(useCatalog: boolean) {
    changed();
    setDesign((current) => ({
      ...current,
      productFallbackPath: useCatalog ? '/products' : undefined,
      sections: useCatalog
        ? current.sections
        : current.sections.map((section) =>
            section.kind === 'PRODUCTS' ? { ...section, enabled: true } : section,
          ),
    }));
  }

  async function request(path: string, method: 'POST' | 'PUT', body: unknown) {
    const response = await fetch(path, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!response.ok) throw new Error(await campaignError(response));
    return response;
  }

  function inputsValid() {
    if (busy || uploads || !formRef.current?.reportValidity()) return false;
    if (saveToLibrary && !saveThemeAs.trim()) {
      setError('برای تم جدید کتابخانه نام وارد کنید.');
      return false;
    }
    for (const section of design.sections) {
      const { enabled, startsTehran, endsTehran } = section;
      const message = !section.title.trim()
        ? 'عنوان بخش را وارد کنید.'
        : enabled &&
            startsTehran &&
            endsTehran &&
            toAsciiDigits(startsTehran) >= toAsciiDigits(endsTehran)
          ? 'زمان پایان هر سکشن باید پس از زمان آغاز آن باشد.'
          : section.slides?.some(({ title, mediaId }) => !title.trim() || !mediaId)
            ? 'برای هر اسلاید عنوان و تصویر دسکتاپ را وارد کنید.'
            : section.entries?.some(
                  (entry) =>
                    !entry.title.trim() || (section.kind === 'BUDGET' && !entry.maxPriceToman),
                )
              ? 'محتوای بخش و سقف قیمت گروه‌های بودجه را تکمیل کنید.'
              : null;
      if (message) {
        setSelectedSectionId(festivalSectionId(section));
        setSectionSettingsOpen(true);
        setError(message);
        return false;
      }
    }
    return true;
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editable || contrastBlocked || !inputsValid()) return;
    const advance = Boolean(
      continueHref &&
      (event.nativeEvent as SubmitEvent).submitter?.getAttribute('value') !== 'stay',
    );
    setBusy(true);
    setError(null);
    try {
      await request(endpoint, 'PUT', {
        ...design,
        expectedRevision: editor.revision,
        saveThemeAs: saveToLibrary ? saveThemeAs.trim() : undefined,
      });
      const canContinue = saved(advance);
      if (advance && continueHref && canContinue) router.push(continueHref);
      router.refresh();
      setStatus('نسخهٔ طرح ذخیره شد.');
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'ذخیرهٔ طرح انجام نشد.');
    } finally {
      setBusy(false);
    }
  }

  async function checkContent() {
    if (!previewLanding || checking || !inputsValid()) return;
    setChecking(true);
    setError(null);
    setContentCheck(undefined);
    try {
      const response = await request(`${endpoint}/preview`, 'POST', {
        ...design,
        landing: previewLanding,
      });
      const { design: projected } = (await response.json()) as Preview;
      setContentCheck({
        draft: design,
        landing: previewLanding,
        emptyIds: projected.sections.flatMap(({ id, empty }) => (id && empty ? [id] : [])),
      });
    } catch (failure) {
      setContentCheck({
        draft: design,
        landing: previewLanding,
        emptyIds: [],
        error: failure instanceof Error ? failure.message : 'بررسی محتوای بخش‌ها انجام نشد.',
      });
    } finally {
      setChecking(false);
    }
  }

  async function restore() {
    if (!editable || busy || uploads || !revisionToRestore) return;
    setBusy(true);
    setError(null);
    try {
      await request(`${endpoint}/restore`, 'POST', {
        expectedRevision: editor.revision,
        revision: Number(revisionToRestore),
      });
      saved();
      setStatus('نسخهٔ انتخاب‌شده به‌عنوان پیش‌نویس جدید ذخیره شد.');
      router.refresh();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'بازگردانی نسخه انجام نشد.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card title={view === 'theme' ? 'تم جشنواره' : 'طراحی صفحهٔ جشنواره'}>
      <form ref={formRef} className="space-y-5" onSubmit={(event) => void save(event)}>
        <fieldset disabled={busy || uploads > 0} className="min-w-0 space-y-4">
          {showTheme && (
            <fieldset disabled={!editable} className="min-w-0 space-y-4">
              <div className="flex flex-wrap items-center gap-2">
                <Dialog open={themePickerOpen} onOpenChange={setThemePickerOpen}>
                  <DialogTrigger asChild>
                    <Button variant="outline">انتخاب تم از کتابخانه</Button>
                  </DialogTrigger>
                  <DialogContent
                    title="انتخاب تم جشنواره"
                    description="نسخهٔ انتخابی در پیش‌نویس این جشنواره کپی می‌شود."
                    size="lg"
                  >
                    <FestivalThemeBrowser
                      selected={design.themeSource}
                      onChoose={({ name, version, theme }) => {
                        changed();
                        setDesign((current) => ({
                          ...current,
                          theme,
                          themeSource: { name, version },
                        }));
                        setThemePickerOpen(false);
                      }}
                    />
                  </DialogContent>
                </Dialog>
                <ButtonLink
                  href={festivalThemesPath}
                  variant="ghost"
                  target="_blank"
                  rel="noreferrer"
                >
                  مدیریت کتابخانه
                </ButtonLink>
                <span className="text-xs [overflow-wrap:anywhere]">
                  {design.themeSource ? (
                    <>
                      الگوی پایهٔ {design.themeSource.name} · نسخهٔ{' '}
                      {design.themeSource.version.toLocaleString('fa-IR')}
                    </>
                  ) : (
                    'الگوی پایهٔ خنثی'
                  )}
                </span>
              </div>
              {editable ? (
                <FestivalThemeEditor
                  theme={design.theme}
                  contrast={contrast}
                  onChange={setTheme}
                  onReset={() => {
                    changed();
                    const initial = initialFestivalDesign(editor);
                    setDesign((current) => ({
                      ...current,
                      theme: initial.theme,
                      themeSource: initial.themeSource,
                    }));
                  }}
                />
              ) : (
                <FestivalThemePreview
                  theme={design.theme}
                  name={design.themeSource?.name ?? 'تم جشنواره'}
                />
              )}
            </fieldset>
          )}

          {showSections && (
            <FestivalSectionDesigner
              sections={design.sections}
              selectedId={selectedSectionId}
              onSelect={setSelectedSectionId}
              settingsOpen={sectionSettingsOpen}
              setSettingsOpen={setSectionSettingsOpen}
              onChange={setSections}
              onStatus={setStatus}
              canHideProducts={Boolean(design.productFallbackPath)}
              emptyIds={currentContentCheck?.emptyIds}
              storefrontPreview={
                <>
                  {storefrontPreview}
                  {previewLanding && (
                    <Button
                      variant="outline"
                      size="sm"
                      loading={checking}
                      onClick={() => void checkContent()}
                    >
                      بررسی محتوای بخش‌ها
                    </Button>
                  )}
                  {currentContentCheck?.error ? (
                    <Alert tone="danger">{currentContentCheck.error}</Alert>
                  ) : (
                    currentContentCheck && (
                      <p role="status" className="text-sm">
                        {currentContentCheck.emptyIds.length
                          ? 'بخش‌های علامت‌خورده محتوای واجد شرایط ندارند و در فروشگاه نمایش داده نمی‌شوند.'
                          : 'همهٔ بخش‌های فعال محتوای قابل نمایش دارند.'}
                      </p>
                    )
                  )}
                </>
              }
              editable={editable}
              pending={busy || uploads > 0}
              renderSettings={(section) => (
                <>
                  {section.kind === 'PRODUCTS' && (
                    <label className="grid gap-1 text-sm">
                      جایگزین فهرست محصولات
                      <Select
                        aria-label="جایگزین فهرست محصولات"
                        className={selectStyle}
                        value={design.productFallbackPath ?? ''}
                        onValueChange={(value) => setProductFallback(value === '/products')}
                        options={[
                          { value: '', label: 'فهرست محصولات همین جشنواره' },
                          { value: '/products', label: 'فهرست عمومی محصولات فروشگاه' },
                        ]}
                      />
                    </label>
                  )}
                  <FestivalSectionEditor
                    section={section}
                    campaignId={campaignId}
                    taxonomy={taxonomy.data}
                    assets={assets}
                    countdownActivities={editor.countdownActivities ?? []}
                    destinations={[
                      { value: '#campaign-products', label: 'مسیر خرید جشنواره' },
                      ...design.sections
                        .filter(
                          (target) =>
                            target.enabled && target !== section && target.kind !== 'PRODUCTS',
                        )
                        .map((target) => ({
                          value: `#festival-section-${festivalSectionId(target)}`,
                          label: `بخش «${target.title}»`,
                        })),
                    ]}
                    update={setSection}
                    uploaded={(asset) =>
                      setAssets((current) => ({ ...current, [asset.id]: asset }))
                    }
                    onPendingChange={(pending) =>
                      setUploads((count) => (pending ? count + 1 : Math.max(0, count - 1)))
                    }
                  />
                </>
              )}
            />
          )}

          {showTheme && editable && (
            <fieldset className="max-w-md space-y-2 rounded-md border border-[var(--admin-color-border)] p-3">
              <legend className="px-1 text-sm font-semibold">محل ذخیرهٔ تم</legend>
              <p className="text-sm">تم در نسخهٔ مستقل همین جشنواره ذخیره می‌شود.</p>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={saveToLibrary}
                  onChange={(event) => {
                    changed();
                    setSaveToLibrary(event.currentTarget.checked);
                  }}
                />
                ذخیرهٔ یک تم جدید در کتابخانه
              </label>
              {saveToLibrary && (
                <label className="grid gap-1 text-sm">
                  نام تم جدید
                  <Input
                    required
                    value={saveThemeAs}
                    maxLength={80}
                    onChange={(event) => {
                      changed();
                      setSaveThemeAs(event.currentTarget.value);
                    }}
                  />
                </label>
              )}
            </fieldset>
          )}
        </fieldset>
        <div className="flex flex-wrap gap-2">
          {editable && (
            <Button type="submit" disabled={uploads > 0 || contrastBlocked} loading={busy}>
              {continueHref ? 'ذخیره و ادامه' : 'ذخیرهٔ نسخهٔ طرح'}
            </Button>
          )}
          {editable && continueHref && (
            <Button
              type="submit"
              value="stay"
              variant="outline"
              disabled={busy || uploads > 0 || contrastBlocked}
            >
              ذخیرهٔ پیش‌نویس
            </Button>
          )}
        </div>
        {showSections && editable && editor.history.length > 1 && (
          <div className="flex flex-wrap items-end gap-2">
            <label className="grid gap-1 text-sm">
              نسخه برای بازگردانی
              <Select
                className={selectStyle}
                value={revisionToRestore}
                onValueChange={setRevisionToRestore}
                aria-label="نسخه برای بازگردانی"
                options={[
                  { value: '', label: 'انتخاب نسخه' },
                  ...editor.history.slice(1).map(({ revision, recordedAt }) => ({
                    value: String(revision),
                    label: `نسخهٔ ${revision.toLocaleString('fa-IR')} · ${new Date(recordedAt).toLocaleString('fa-IR', { timeZone: 'Asia/Tehran' })}`,
                  })),
                ]}
              />
            </label>
            <Button
              variant="outline"
              disabled={busy || uploads > 0 || !revisionToRestore}
              onClick={() => void restore()}
            >
              بازگردانی طرح
            </Button>
          </div>
        )}
        {error && <Alert tone="danger">{error}</Alert>}
        <p role="status" className="text-xs">
          {status}
        </p>
        <p className="text-xs">
          طرح با چرخهٔ تأیید و زمان‌بندی همین کمپین در فروشگاه منتشر می‌شود.
        </p>
      </form>
    </Card>
  );
}
