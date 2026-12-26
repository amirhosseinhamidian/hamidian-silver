'use client';

import { useId, useRef, useState, type ReactNode } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogClose, DialogContent, DialogTrigger } from '@/components/ui/dialog';
import { formatAdminInteger } from '@/lib/presentation/formatters';
import { cn } from '@/lib/ui/cn';
import {
  FestivalSectionThumbnail,
  festivalSectionId,
  festivalSectionIsAvailable,
  festivalSectionKinds,
  festivalSectionLabels,
  newFestivalSection,
  type FestivalSection,
} from './festival-section-cards';

import { FestivalPreviewSelectionContext } from './festival-live-preview';

type Kind = FestivalSection['kind'];

const sectionDragType = 'application/x-hamidian-festival-section';
const fullScreen =
  '!inset-0 !top-0 !h-[100dvh] !max-h-none !w-full !max-w-none !translate-x-0 !translate-y-0 !rounded-none';
const panelClass = 'min-w-0 space-y-3 rounded-lg border border-[var(--admin-color-border)] p-3';

function StructurePreview({
  sections,
  selectedId,
  onChoose,
  disabled,
}: {
  sections: FestivalSection[];
  selectedId?: string;
  onChoose?: (id: string) => void;
  disabled?: boolean;
}) {
  const active = sections.filter(({ enabled }) => enabled);
  if (!active.length) return <p className="text-sm">بخش فعالی برای نمایش وجود ندارد.</p>;
  return (
    <ol aria-label="پیش‌نمایش ترتیب بخش‌ها" className="space-y-2">
      {active.map((section) => {
        const id = festivalSectionId(section);
        const title = section.title.trim() || festivalSectionLabels[section.kind];
        const visual = (
          <>
            <span className="block text-sm font-semibold [overflow-wrap:anywhere]">{title}</span>
            <FestivalSectionThumbnail kind={section.kind} />
          </>
        );
        return (
          <li key={id} className="min-w-0">
            {onChoose ? (
              <button
                type="button"
                aria-label={`انتخاب ${title} در پیش‌نمایش`}
                aria-current={selectedId === id ? 'true' : undefined}
                onClick={() => onChoose(id)}
                disabled={disabled}
                className={cn(
                  'block w-full space-y-2 rounded-md border p-2 text-start focus-visible:outline-2 focus-visible:outline-[var(--admin-color-primary)]',
                  selectedId === id
                    ? 'border-[var(--admin-color-primary)]'
                    : 'border-[var(--admin-color-border)] hover:bg-[var(--admin-color-surface-subtle)]',
                )}
              >
                {visual}
              </button>
            ) : (
              <div className="space-y-2 rounded-md border border-[var(--admin-color-border)] p-2">
                {visual}
              </div>
            )}
          </li>
        );
      })}
    </ol>
  );
}

export function FestivalSectionDesigner({
  sections,
  selectedId,
  onSelect,
  settingsOpen,
  setSettingsOpen,
  onChange,
  onStatus,
  renderSettings,
  storefrontPreview,
  canHideProducts,
  emptyIds,
  editable,
  pending,
}: {
  sections: FestivalSection[];
  selectedId?: string;
  onSelect: (id: string) => void;
  settingsOpen: boolean;
  setSettingsOpen: (open: boolean) => void;
  onChange: (sections: FestivalSection[]) => void;
  onStatus: (message: string) => void;
  renderSettings: (section: FestivalSection) => ReactNode;
  storefrontPreview?: ReactNode;
  canHideProducts?: boolean;
  emptyIds?: string[];
  editable: boolean;
  pending: boolean;
}) {
  const id = useId();
  const settingsTitle = useRef<HTMLHeadingElement>(null);
  const addedFromLibrary = useRef(false);
  const [listOpen, setListOpen] = useState(true);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [dropTarget, setDropTarget] = useState<string>();
  const selected =
    sections.find((section) => festivalSectionId(section) === selectedId) ?? sections[0];
  const selectedKey = selected && festivalSectionId(selected);

  function choose(key: string) {
    if (pending || !sections.some((section) => festivalSectionId(section) === key)) return;
    setSettingsOpen(true);
    onSelect(key);
    requestAnimationFrame(() => settingsTitle.current?.focus());
  }

  function add(kind: Kind, source?: FestivalSection) {
    if (pending || !editable || !festivalSectionIsAvailable(kind, sections)) return;
    const key = crypto.randomUUID();
    const section = source
      ? {
          ...source,
          id: key,
          title: `کپی ${source.title.trim() || festivalSectionLabels[kind]}`.slice(0, 100),
        }
      : newFestivalSection(kind, key);
    const next = [...sections];
    const after = source ? sections.indexOf(source) + 1 : sections.length;
    next.splice(after, 0, section);
    onChange(next);
    onSelect(key);
    setSettingsOpen(true);
    if (!source) {
      addedFromLibrary.current = true;
      setLibraryOpen(false);
    }
    onStatus(`بخش «${section.title}» اضافه شد.`);
    if (source) requestAnimationFrame(() => settingsTitle.current?.focus());
  }

  function remove(section: FestivalSection) {
    if (pending || !editable || section.kind === 'PRODUCTS') return;
    const index = sections.indexOf(section);
    if (index < 0) return;
    const next = sections.filter((_, position) => position !== index);
    onChange(next);
    if (festivalSectionId(section) === selectedKey) {
      const replacement = next[index] ?? next[index - 1];
      if (replacement) choose(festivalSectionId(replacement));
    }
    onStatus(`بخش «${section.title}» از پیش‌نویس حذف شد.`);
  }

  function move(fromId: string, toId: string) {
    if (!editable || pending || fromId === toId) return;
    const from = sections.findIndex((section) => festivalSectionId(section) === fromId);
    const to = sections.findIndex((section) => festivalSectionId(section) === toId);
    if (from < 0 || to < 0) return;
    const next = [...sections];
    const [section] = next.splice(from, 1);
    next.splice(to, 0, section);
    onChange(next);
    onStatus(`بخش «${section.title}» به ردیف ${formatAdminInteger(to + 1)} رفت.`);
  }

  return (
    <section aria-label="طراح سکشن‌های جشنواره" className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          variant="outline"
          aria-controls={`${id}-list`}
          aria-expanded={listOpen}
          onClick={() => setListOpen(!listOpen)}
        >
          فهرست بخش‌ها
        </Button>
        <Button
          size="sm"
          variant="outline"
          aria-controls={`${id}-settings`}
          aria-expanded={settingsOpen}
          onClick={() => setSettingsOpen(!settingsOpen)}
        >
          تنظیمات بخش
        </Button>
        <Dialog>
          <DialogTrigger asChild>
            <Button size="sm" variant="outline">
              پیش‌نمایش تمام‌صفحهٔ طرح
            </Button>
          </DialogTrigger>
          <DialogContent title="پیش‌نمایش تمام‌صفحهٔ طرح" className={fullScreen}>
            <div className="mx-auto max-w-4xl">
              <StructurePreview sections={sections} />
            </div>
          </DialogContent>
        </Dialog>
      </div>
      <div
        className={cn(
          'grid min-w-0 items-start gap-3',
          listOpen && settingsOpen
            ? 'xl:grid-cols-[minmax(12rem,1fr)_minmax(0,1.35fr)_minmax(17rem,1.25fr)]'
            : listOpen
              ? 'xl:grid-cols-[minmax(12rem,1fr)_minmax(0,2fr)]'
              : settingsOpen
                ? 'xl:grid-cols-[minmax(0,1.4fr)_minmax(17rem,1fr)]'
                : '',
        )}
      >
        <section
          id={`${id}-list`}
          hidden={!listOpen}
          aria-label="فهرست بخش‌ها"
          className={panelClass}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold">بخش‌های جشنواره</h3>
            {editable && (
              <Dialog open={libraryOpen} onOpenChange={setLibraryOpen}>
                <DialogTrigger asChild>
                  <Button size="sm" disabled={pending}>
                    کتابخانهٔ بخش‌ها
                  </Button>
                </DialogTrigger>
                <DialogContent
                  title="کتابخانهٔ بخش‌های جشنواره"
                  size="lg"
                  onCloseAutoFocus={(event) => {
                    if (!addedFromLibrary.current) return;
                    addedFromLibrary.current = false;
                    event.preventDefault();
                    settingsTitle.current?.focus();
                  }}
                >
                  <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {festivalSectionKinds.map((kind) => {
                      const available = festivalSectionIsAvailable(kind, sections);
                      const label = festivalSectionLabels[kind];
                      return (
                        <li
                          key={kind}
                          className="min-w-0 space-y-2 rounded-lg border border-[var(--admin-color-border)] p-2.5"
                        >
                          <FestivalSectionThumbnail kind={kind} />
                          <h4 className="text-sm font-semibold">{label}</h4>
                          <Button
                            size="sm"
                            variant="outline"
                            aria-label={`افزودن ${label}`}
                            disabled={!available}
                            onClick={() => add(kind)}
                          >
                            {available ? 'افزودن بخش' : 'سقف تعداد تکمیل است'}
                          </Button>
                        </li>
                      );
                    })}
                  </ul>
                </DialogContent>
              </Dialog>
            )}
          </div>
          <ol aria-label="ترتیب بخش‌های جشنواره" className="space-y-2">
            {sections.map((section, index) => {
              const key = festivalSectionId(section);
              const active = key === selectedKey;
              const title = section.title.trim() || festivalSectionLabels[section.kind];
              return (
                <li
                  key={key}
                  data-section-id={key}
                  onDragOver={(event) => {
                    if (pending || !editable || !event.dataTransfer.types.includes(sectionDragType))
                      return;
                    event.preventDefault();
                    event.dataTransfer.dropEffect = 'move';
                    setDropTarget(key);
                  }}
                  onDragLeave={(event) => {
                    if (!event.currentTarget.contains(event.relatedTarget as Node | null))
                      setDropTarget(undefined);
                  }}
                  onDrop={(event) => {
                    if (!event.dataTransfer.types.includes(sectionDragType)) return;
                    event.preventDefault();
                    setDropTarget(undefined);
                    move(event.dataTransfer.getData(sectionDragType), key);
                  }}
                  className={cn(
                    'space-y-1 rounded-md border p-2',
                    active || dropTarget === key
                      ? 'border-[var(--admin-color-primary)] bg-[var(--admin-color-primary-soft)]'
                      : 'border-[var(--admin-color-border)]',
                  )}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <button
                      type="button"
                      aria-current={active ? 'true' : undefined}
                      aria-label={`انتخاب ${title}`}
                      className="min-w-0 rounded text-start text-sm font-semibold [overflow-wrap:anywhere] focus-visible:outline-2 focus-visible:outline-[var(--admin-color-primary)]"
                      onClick={() => choose(key)}
                      disabled={pending}
                    >
                      {title}
                    </button>
                    <Badge>{section.enabled ? 'فعال' : 'غیرفعال'}</Badge>
                    {emptyIds?.includes(key) && (
                      <Badge tone="warning">بدون محتوای قابل نمایش</Badge>
                    )}
                  </div>
                  {editable && (
                    <div className="flex flex-wrap items-center gap-1">
                      <span
                        draggable={!pending}
                        title="برای جابه‌جایی بکشید"
                        aria-hidden="true"
                        data-section-drag
                        className="cursor-grab px-2 text-lg"
                        onDragStart={(event) => {
                          event.dataTransfer.effectAllowed = 'move';
                          event.dataTransfer.setData(sectionDragType, key);
                        }}
                        onDragEnd={() => setDropTarget(undefined)}
                      >
                        ⠿
                      </span>
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-label={`بردن ${title} به بالا`}
                        disabled={index === 0 || pending}
                        onClick={() => move(key, festivalSectionId(sections[index - 1]))}
                      >
                        ↑
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-label={`بردن ${title} به پایین`}
                        disabled={index === sections.length - 1 || pending}
                        onClick={() => move(key, festivalSectionId(sections[index + 1]))}
                      >
                        ↓
                      </Button>
                    </div>
                  )}
                </li>
              );
            })}
          </ol>
        </section>

        <section aria-label="پیش‌نمایش چیدمان" className={panelClass}>
          <h3 className="text-sm font-bold">پیش‌نمایش چیدمان</h3>
          <FestivalPreviewSelectionContext
            value={{ sectionId: selectedKey, onSelectSection: choose }}
          >
            {storefrontPreview}
          </FestivalPreviewSelectionContext>
          <StructurePreview
            sections={sections}
            selectedId={selectedKey}
            onChoose={choose}
            disabled={pending}
          />
        </section>

        <section
          id={`${id}-settings`}
          hidden={!settingsOpen}
          aria-label="تنظیمات بخش"
          className={`${panelClass} @container`}
        >
          <h3
            tabIndex={-1}
            ref={settingsTitle}
            className="text-sm font-bold [overflow-wrap:anywhere]"
          >
            {selected
              ? `تنظیمات ${selected.title.trim() || festivalSectionLabels[selected.kind]}`
              : 'تنظیمات بخش'}
          </h3>
          {selected && (
            <fieldset
              key={selectedKey}
              disabled={!editable || pending}
              className="min-w-0 space-y-3"
            >
              <label className="flex flex-wrap items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={selected.enabled}
                  disabled={selected.kind === 'PRODUCTS' && !canHideProducts}
                  onChange={(event) => {
                    const enabled = event.currentTarget.checked;
                    onChange(
                      sections.map((section) =>
                        section === selected ? { ...section, enabled } : section,
                      ),
                    );
                    onStatus(`بخش «${selected.title}» ${enabled ? 'فعال' : 'غیرفعال'} شد.`);
                  }}
                />
                نمایش بخش در فروشگاه
              </label>
              {editable && selected.kind !== 'PRODUCTS' && (
                <div className="flex flex-wrap gap-2">
                  {festivalSectionIsAvailable(selected.kind, sections) && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => add(selected.kind, selected)}
                    >
                      تکثیر بخش
                    </Button>
                  )}
                  <Dialog>
                    <DialogTrigger asChild>
                      <Button size="sm" variant="ghost">
                        حذف بخش
                      </Button>
                    </DialogTrigger>
                    <DialogContent
                      title="حذف بخش از پیش‌نویس"
                      description={`بخش «${selected.title}» با تنظیماتش از پیش‌نویس حذف می‌شود.`}
                    >
                      <div className="flex flex-wrap gap-2">
                        <DialogClose asChild>
                          <Button size="sm" variant="outline">
                            انصراف
                          </Button>
                        </DialogClose>
                        <DialogClose asChild>
                          <Button size="sm" variant="danger" onClick={() => remove(selected)}>
                            تأیید حذف بخش
                          </Button>
                        </DialogClose>
                      </div>
                    </DialogContent>
                  </Dialog>
                </div>
              )}
              {renderSettings(selected)}
            </fieldset>
          )}
        </section>
      </div>
    </section>
  );
}
