'use client';

import type { components } from '@hamidian/contracts';
import { useState } from 'react';
import { SiteMediaField } from '@/components/site-settings/site-media-field';
import { Button } from '@/components/ui/button';
import { DualCalendarPicker } from '@/components/ui/dual-calendar-picker';
import { Input } from '@/components/ui/form-control';
import { FormField } from '@/components/ui/form-field';
import { MoneyInput } from '@/components/ui/money-input';
import { Select } from '@/components/ui/select';
import { parseAdminWholeToman, toAsciiDigits } from '@/lib/presentation/formatters';
import type { SiteMedia } from '@/lib/site-settings/site-settings-model';

type GiftPreset = components['schemas']['GiftPresetDto'];
type Draft = Omit<GiftPreset, 'minToman' | 'maxToman' | 'order'> & {
  minToman: string;
  maxToman: string;
  order: string;
};
type Groups = components['schemas']['GiftOptionGroupsDto'];
const fields = [
  ['recipient', 'گیرنده'],
  ['occasion', 'مناسبت'],
  ['category', 'دستهٔ هدیه'],
  ['style', 'سبک هدیه'],
] as const;
const dateFormatter = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Tehran',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

export function giftPresetDrafts(presets: readonly GiftPreset[] = []): Draft[] {
  return presets.map((preset) => ({
    ...preset,
    order: String(preset.order),
    minToman: String(preset.minToman ?? ''),
    maxToman: String(preset.maxToman ?? ''),
  }));
}

export function giftPresetsFromDrafts(drafts: readonly Draft[]): GiftPreset[] {
  const slugs = new Set<string>();
  return drafts.map(({ order, minToman, maxToman, ...draft }) => {
    const slug = draft.slug.trim();
    const title = draft.title.trim();
    const label = title || slug || 'مسیر جدید';
    const minimum = parseAdminWholeToman(minToman);
    const maximum = parseAdminWholeToman(maxToman);
    if (!title || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) || slug.length > 48 || slugs.has(slug)) {
      throw new Error(`عنوان و شناسهٔ یکتای «${label}» را بررسی کنید.`);
    }
    if (!/^\d{1,4}$/.test(order)) throw new Error(`ترتیب «${label}» باید بین صفر تا ۹۹۹۹ باشد.`);
    if (
      (minToman && (minimum === null || minimum < 1 || maximum === null || minimum > maximum)) ||
      (maxToman && (maximum === null || maximum < 1 || maximum > 2147483647))
    ) {
      throw new Error(`بازهٔ بودجهٔ «${label}» را بررسی کنید.`);
    }
    if (!maximum && !fields.some(([key]) => draft[key])) {
      throw new Error(`برای «${label}» دست‌کم یک پیش‌انتخاب تعیین کنید.`);
    }
    if (
      Boolean(draft.startsAt) !== Boolean(draft.endsAt) ||
      (draft.startsAt && draft.endsAt && Date.parse(draft.startsAt) >= Date.parse(draft.endsAt))
    ) {
      throw new Error(`آغاز و پایان نمایش «${label}» را بررسی کنید.`);
    }
    slugs.add(slug);
    return {
      ...draft,
      title,
      slug,
      order: Number(order),
      minToman: minimum ?? undefined,
      maxToman: maximum ?? undefined,
    };
  });
}

export function GiftPresetEditor({
  drafts,
  available,
  media,
  disabled,
  onChange,
  onUploadChange,
}: Readonly<{
  drafts: readonly Draft[];
  available: Groups;
  media: readonly SiteMedia[];
  disabled: boolean;
  onChange: (drafts: Draft[]) => void;
  onUploadChange: (pending: boolean) => void;
}>) {
  const [index, setIndex] = useState(0);
  const [uploads, setUploads] = useState<Record<string, SiteMedia>>({});
  const position = Math.min(index, drafts.length - 1);
  const draft = drafts[position];
  const image = draft?.mediaId
    ? (uploads[draft.mediaId] ?? media.find(({ id }) => id === draft.mediaId))
    : undefined;
  const update = (patch: Partial<Draft>) =>
    onChange(drafts.map((item, current) => (current === position ? { ...item, ...patch } : item)));

  return (
    <section
      className="space-y-4 rounded-lg border border-[var(--admin-color-border)] bg-[var(--admin-color-surface)] p-4"
      aria-labelledby="gift-presets-title"
    >
      <h2 id="gift-presets-title" className="font-bold">
        مسیرهای سریع انتخاب هدیه
      </h2>
      <p className="text-sm">
        انتخاب‌های این مسیر به‌صورت اولیه در فرم وارد می‌شوند و مشتری می‌تواند آن‌ها را تغییر دهد.
      </p>
      <div className="flex flex-wrap items-end gap-3">
        {draft && (
          <div className="w-full sm:max-w-xs">
            <FormField id="gift-preset-picker" label="مسیر برای ویرایش">
              {(props) => (
                <Select
                  {...props}
                  value={String(position)}
                  disabled={disabled}
                  onValueChange={(value) => setIndex(Number(value))}
                  options={drafts.map(({ title, slug }, item) => ({
                    value: String(item),
                    label: title || slug || 'مسیر جدید',
                  }))}
                />
              )}
            </FormField>
          </div>
        )}
        <Button
          type="button"
          variant="outline"
          disabled={disabled || drafts.length >= 20}
          onClick={() => {
            setIndex(drafts.length);
            onChange([
              ...drafts,
              {
                slug: '',
                title: '',
                enabled: false,
                order: String(drafts.length),
                minToman: '',
                maxToman: '',
              },
            ]);
          }}
        >
          افزودن مسیر
        </Button>
      </div>
      {draft ? (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <FormField id="gift-preset-title" label="عنوان مسیر" required>
              {(props) => (
                <Input
                  {...props}
                  maxLength={100}
                  disabled={disabled}
                  value={draft.title}
                  onChange={(event) => update({ title: event.target.value })}
                />
              )}
            </FormField>
            <FormField
              id="gift-preset-slug"
              label="شناسهٔ لینک"
              hint="حروف کوچک انگلیسی، عدد و خط تیره. تغییر شناسه، لینک قبلی را غیرفعال می‌کند."
              required
            >
              {(props) => (
                <Input
                  {...props}
                  dir="ltr"
                  maxLength={48}
                  placeholder="birthday"
                  disabled={disabled}
                  value={draft.slug}
                  onChange={(event) => update({ slug: event.target.value })}
                />
              )}
            </FormField>
            {fields.map(([key, label]) => (
              <FormField key={key} id={`gift-preset-${key}`} label={label}>
                {(props) => (
                  <Select
                    {...props}
                    disabled={disabled}
                    value={draft[key] ?? ''}
                    options={[
                      { value: '', label: 'بدون پیش‌انتخاب' },
                      ...available[key],
                      ...(draft[key] && !available[key].some(({ value }) => value === draft[key])
                        ? [{ value: draft[key], label: 'گزینهٔ دیگر در دسترس نیست' }]
                        : []),
                    ]}
                    onValueChange={(value) => update({ [key]: value || undefined })}
                  />
                )}
              </FormField>
            ))}
            <FormField id="gift-preset-min" label="حداقل بودجه (تومان)">
              {(props) => (
                <MoneyInput
                  {...props}
                  disabled={disabled}
                  value={draft.minToman}
                  onChange={(event) => update({ minToman: event.target.value })}
                />
              )}
            </FormField>
            <FormField
              id="gift-preset-max"
              label="حداکثر بودجه (تومان)"
              hint="برای پیش‌انتخاب بودجه سقف را وارد کنید."
            >
              {(props) => (
                <MoneyInput
                  {...props}
                  disabled={disabled}
                  value={draft.maxToman}
                  onChange={(event) => update({ maxToman: event.target.value })}
                />
              )}
            </FormField>
            <fieldset disabled={disabled} className="contents">
              <DualCalendarPicker
                label="تاریخ شروع نمایش"
                kind="date"
                value={draft.startsAt ? dateFormatter.format(new Date(draft.startsAt)) : ''}
                onChange={(value) =>
                  update({ startsAt: value ? `${value}T00:00:00+03:30` : undefined })
                }
              />
              <DualCalendarPicker
                label="تاریخ پایان نمایش (انحصاری)"
                kind="date"
                value={draft.endsAt ? dateFormatter.format(new Date(draft.endsAt)) : ''}
                onChange={(value) =>
                  update({ endsAt: value ? `${value}T00:00:00+03:30` : undefined })
                }
              />
            </fieldset>
            <FormField id="gift-preset-order" label="ترتیب نمایش" required>
              {(props) => (
                <Input
                  {...props}
                  inputMode="numeric"
                  disabled={disabled}
                  value={draft.order}
                  onChange={(event) => update({ order: toAsciiDigits(event.target.value) })}
                />
              )}
            </FormField>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={draft.enabled}
                disabled={disabled}
                onChange={(event) => update({ enabled: event.target.checked })}
              />
              نمایش مسیر در فروشگاه
            </label>
          </div>
          <div className="sm:max-w-sm">
            <SiteMediaField
              key={position}
              label="تصویر مسیر سریع"
              aspect="card"
              media={image ?? null}
              altText={draft.title}
              disabled={disabled}
              onUploaded={(item) => {
                setUploads((previous) => ({ ...previous, [item.id]: item }));
                update({ mediaId: item.id });
              }}
              onClear={() => update({ mediaId: null })}
              onPendingChange={onUploadChange}
            />
          </div>
          {/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(draft.slug) && (
            <p className="text-sm">
              لینک مسیر <bdi dir="ltr">/gift-finder?preset={draft.slug}</bdi>
            </p>
          )}
          <Button
            type="button"
            variant="ghost"
            disabled={disabled}
            onClick={() => {
              onChange(drafts.filter((_, current) => current !== position));
              setIndex(Math.max(0, position - 1));
            }}
          >
            حذف مسیر از تنظیمات
          </Button>
        </div>
      ) : (
        <p className="text-sm">مسیر سریعی تنظیم نشده است.</p>
      )}
    </section>
  );
}
