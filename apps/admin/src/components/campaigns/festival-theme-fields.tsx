'use client';

import type { components } from '@hamidian/contracts';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/form-control';
import { Select } from '@/components/ui/select';

export type FestivalTheme = components['schemas']['FestivalThemeDto'];

export const neutralFestivalTheme: FestivalTheme = {
  background: '#f8f6f3',
  surface: '#ffffff',
  foreground: '#251c24',
  accent: '#67344a',
  decoration: 'NONE',
  motion: 'STILL',
};
type CardTheme = NonNullable<FestivalTheme['card']>;

const colors = [
  ['background', 'پس‌زمینه'],
  ['surface', 'سطح کارت‌ها'],
  ['foreground', 'متن'],
  ['accent', 'رنگ تأکید'],
] as const;

const selectClass = 'min-h-10 min-w-0 rounded-md border border-[var(--admin-color-border)] px-2';

const cardColors = [
  ['surface', 'سطح کارت محصول', 'surface'],
  ['border', 'حاشیهٔ کارت', 'accent'],
  ['discount', 'نشان درصد تخفیف', 'foreground'],
  ['tag', 'برچسب جشنواره', 'foreground'],
  ['price', 'قیمت تخفیفی', 'foreground'],
  ['quota', 'نوار سهمیه', 'foreground'],
  ['action', 'دکمه و آیکون علاقه‌مندی', 'foreground'],
] as const;

function FestivalCardThemeFields({
  theme,
  onChange,
}: {
  theme: FestivalTheme;
  onChange: (theme: FestivalTheme) => void;
}) {
  const card = theme.card ?? {};
  const change = (values: Partial<CardTheme>) =>
    onChange({ ...theme, card: { ...card, ...values } });

  return (
    <details className="col-span-full rounded-md border border-[var(--admin-color-border)] p-3">
      <summary className="cursor-pointer text-sm font-semibold">ظاهر کارت محصولات جشنواره</summary>
      <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
        {cardColors.map(([key, label, fallback]) => (
          <div key={key} className="grid min-w-0 gap-1 text-sm">
            <label className="grid gap-1">
              {label}
              <Input
                type="color"
                value={card[key] ?? theme[fallback]}
                onChange={(event) => change({ [key]: event.currentTarget.value })}
              />
            </label>
            {card[key] && (
              <Button
                size="sm"
                variant="ghost"
                aria-label={`بازگرداندن رنگ ${label} به رنگ تم`}
                onClick={() => change({ [key]: undefined })}
              >
                رنگ تم
              </Button>
            )}
          </div>
        ))}
        <label className="grid min-w-0 gap-1 text-sm">
          فاصله‌گذاری محتوا
          <Select
            className={selectClass}
            value={card.density ?? 'STANDARD'}
            onValueChange={(value) =>
              change({ density: value === 'COMPACT' ? 'COMPACT' : 'STANDARD' })
            }
            aria-label="فاصله‌گذاری محتوا"
            options={[
              { value: 'STANDARD', label: 'معمولی' },
              { value: 'COMPACT', label: 'فشرده' },
            ]}
          />
        </label>
        <label className="grid min-w-0 gap-1 text-sm">
          سایهٔ کارت
          <Select
            className={selectClass}
            value={card.shadow ?? 'NONE'}
            onValueChange={(value) => change({ shadow: value === 'SOFT' ? 'SOFT' : 'NONE' })}
            aria-label="سایهٔ کارت"
            options={[
              { value: 'NONE', label: 'بدون سایه' },
              { value: 'SOFT', label: 'ملایم' },
            ]}
          />
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={card.hoverEmphasis ?? true}
            onChange={(event) => change({ hoverEmphasis: event.currentTarget.checked })}
          />
          برجسته شدن حاشیه با اشاره‌گر
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={card.showDescription ?? true}
            onChange={(event) => change({ showDescription: event.currentTarget.checked })}
          />
          نمایش توضیح کوتاه محصول
        </label>
      </div>
      {theme.card && (
        <Button
          className="mt-2"
          size="sm"
          variant="outline"
          onClick={() => onChange({ ...theme, card: undefined })}
        >
          بازنشانی ظاهر کارت
        </Button>
      )}
    </details>
  );
}

export function FestivalThemeFields({
  theme,
  onChange,
}: {
  theme: FestivalTheme;
  onChange: (theme: FestivalTheme) => void;
}) {
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
      {colors.map(([key, label]) => (
        <label key={key} className="grid min-w-0 gap-1 text-sm">
          {label}
          <Input
            type="color"
            value={theme[key] ?? theme.background}
            onChange={(event) => onChange({ ...theme, [key]: event.currentTarget.value })}
          />
        </label>
      ))}
      <details className="col-span-full rounded-md border border-[var(--admin-color-border)] p-3">
        <summary className="cursor-pointer text-sm font-semibold">پس‌زمینه و حرکت</summary>
        <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
          <label className="grid min-w-0 gap-1 text-sm">
            نقش پس‌زمینه
            <Select
              className={selectClass}
              value={theme.decoration}
              onValueChange={(value) =>
                onChange({
                  ...theme,
                  decoration: value as FestivalTheme['decoration'],
                })
              }
              aria-label="نقش پس‌زمینه"
              options={[
                { value: 'NONE', label: 'ساده' },
                { value: 'DOTS', label: 'نقطه‌ای' },
                { value: 'LINES', label: 'خطی' },
              ]}
            />
          </label>
          <label className="grid min-w-0 gap-1 text-sm">
            حرکت اسلایدها
            <Select
              className={selectClass}
              value={theme.motion}
              onValueChange={(value) =>
                onChange({ ...theme, motion: value as FestivalTheme['motion'] })
              }
              aria-label="حرکت اسلایدها"
              options={[
                { value: 'STILL', label: 'با کنترل دستی' },
                { value: 'SOFT', label: 'چرخش خودکار' },
              ]}
            />
          </label>
          <label className="grid min-w-0 gap-1 text-sm">
            رنگ آغاز گرادیان
            <Input
              type="color"
              value={theme.gradient ?? theme.background}
              onChange={(event) => onChange({ ...theme, gradient: event.currentTarget.value })}
            />
          </label>
          {theme.gradient && (
            <Button
              size="sm"
              variant="outline"
              className="self-end justify-self-start"
              onClick={() => onChange({ ...theme, gradient: undefined })}
            >
              حذف گرادیان
            </Button>
          )}
        </div>
      </details>
      <FestivalCardThemeFields theme={theme} onChange={onChange} />
    </div>
  );
}

export function FestivalThemePreview({ theme, name }: { theme: FestivalTheme; name: string }) {
  const patternColor = `${theme.foreground}24`;
  const pattern =
    theme.decoration === 'DOTS'
      ? `radial-gradient(${patternColor} 1px, transparent 1px)`
      : theme.decoration === 'LINES'
        ? `repeating-linear-gradient(45deg, transparent 0 7px, ${patternColor} 7px 8px)`
        : undefined;
  const surface = theme.card?.surface ?? theme.surface;
  const border = theme.card?.border ?? theme.accent;

  return (
    <div
      role="img"
      aria-label={`پیش‌نمایش رنگ‌های ${name}`}
      className="flex aspect-[2/1] flex-col overflow-hidden rounded-md border p-3"
      style={{
        backgroundColor: theme.background,
        backgroundImage: theme.gradient
          ? `linear-gradient(155deg, ${theme.gradient}, ${theme.background})`
          : undefined,
      }}
    >
      <div
        aria-hidden="true"
        className="flex flex-1 items-center rounded-sm px-3"
        style={{
          backgroundImage: pattern,
          backgroundSize: theme.decoration === 'DOTS' ? '8px 8px' : undefined,
        }}
      >
        <div className="w-5/12 space-y-1">
          <div className="h-1.5 rounded-full" style={{ backgroundColor: theme.foreground }} />
          <div className="h-1 w-2/3 rounded-full" style={{ backgroundColor: theme.foreground }} />
          <div className="h-2 w-1/2 rounded-sm" style={{ backgroundColor: theme.accent }} />
        </div>
      </div>
      <div aria-hidden="true" className="mt-2 grid h-[38%] grid-cols-3 gap-1.5">
        {[0, 1, 2].map((card) => (
          <div
            key={card}
            className="flex min-w-0 flex-col justify-end gap-1 rounded-sm border p-1.5"
            style={{ backgroundColor: surface, borderColor: border }}
          >
            <div className="h-1 w-2/3 rounded-full" style={{ backgroundColor: theme.foreground }} />
            <div
              className="h-1 w-1/2 rounded-full"
              style={{ backgroundColor: theme.card?.price ?? theme.accent }}
            />
          </div>
        ))}
      </div>
    </div>
  );
}
