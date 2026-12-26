import type { components } from '@hamidian/contracts';

export type FestivalSection = components['schemas']['FestivalSectionDto'];
type SectionKind = FestivalSection['kind'];

export const festivalSectionLabels: Record<SectionKind, string> = {
  HERO: 'اسلایدهای آغاز صفحه',
  COUNTDOWN: 'زمان باقی‌مانده',
  INTRO: 'معرفی جشنواره',
  HIGHLIGHTS: 'مزیت‌های جشنواره',
  CATEGORIES: 'خرید بر اساس دسته',
  DISCOUNTS: 'تخفیف‌های بزرگ',
  PICKS: 'منتخب مدیر',
  LOW_QUOTA: 'نزدیک پایان سهمیه',
  BUDGET: 'خرید بر اساس بودجه',
  OFFERS: 'پیشنهادهای جشنواره',
  PRODUCTS: 'همهٔ محصولات',
  FAQ: 'سؤالات متداول',
};

export const festivalSectionKinds = Object.keys(festivalSectionLabels) as SectionKind[];

// The API enforces the same instance and layout limits, including for direct saves.
const repeatable = new Set<SectionKind>(['HIGHLIGHTS', 'PICKS', 'FAQ']);
export const festivalSectionLimit = 24;

export function festivalSectionId({ id, kind }: FestivalSection) {
  return id ?? kind.toLowerCase();
}

export function festivalSectionIsAvailable(kind: SectionKind, sections: FestivalSection[]) {
  return (
    sections.length < festivalSectionLimit &&
    sections.filter((section) => section.kind === kind).length < (repeatable.has(kind) ? 3 : 1)
  );
}

export function newFestivalSection(kind: SectionKind, id = kind.toLowerCase()): FestivalSection {
  return { id, kind, title: festivalSectionLabels[kind], enabled: true, layout: 'GRID' };
}

const productSections = new Set<SectionKind>([
  'CATEGORIES',
  'DISCOUNTS',
  'PICKS',
  'LOW_QUOTA',
  'OFFERS',
  'PRODUCTS',
]);

export function FestivalSectionThumbnail({ kind }: { kind: SectionKind }) {
  const tiles = productSections.has(kind) ? 4 : kind === 'BUDGET' || kind === 'HIGHLIGHTS' ? 3 : 0;
  if (tiles) {
    return (
      <div
        aria-hidden="true"
        className="grid h-14 grid-flow-col auto-cols-fr gap-1.5 rounded-md bg-[var(--admin-color-surface-subtle)] p-2"
      >
        {Array.from({ length: tiles }, (_, index) => (
          <span
            key={index}
            className="flex flex-col justify-end gap-1 rounded border border-[var(--admin-color-border)] bg-[var(--admin-color-surface)] p-1"
          >
            <span className="h-1 w-3/4 rounded-full bg-[var(--admin-color-border-strong)]" />
            <span className="h-1 w-1/2 rounded-full bg-[var(--admin-color-border)]" />
          </span>
        ))}
      </div>
    );
  }
  if (kind === 'COUNTDOWN') {
    return (
      <div
        aria-hidden="true"
        className="flex h-14 items-center justify-center gap-1.5 rounded-md bg-[var(--admin-color-surface-subtle)]"
      >
        {[0, 1, 2, 3].map((tile) => (
          <span
            key={tile}
            className="size-6 rounded border border-[var(--admin-color-border)] bg-[var(--admin-color-surface)]"
          />
        ))}
      </div>
    );
  }
  return (
    <div
      aria-hidden="true"
      className={`flex h-14 flex-col justify-center gap-1.5 rounded-md p-3 ${kind === 'HERO' ? 'bg-[var(--admin-color-primary-soft)]' : 'bg-[var(--admin-color-surface-subtle)]'}`}
    >
      <span className="h-1.5 w-2/5 rounded-full bg-[var(--admin-color-border-strong)]" />
      <span className="h-1 w-2/3 rounded-full bg-[var(--admin-color-border)]" />
      {kind !== 'HERO' && (
        <span className="h-1 w-1/2 rounded-full bg-[var(--admin-color-border)]" />
      )}
    </div>
  );
}
