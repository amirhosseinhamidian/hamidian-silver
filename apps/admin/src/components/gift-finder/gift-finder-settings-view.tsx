'use client';

import type { components } from '@hamidian/contracts';
import { GiftPerformanceView } from './gift-performance-view';
import { useState, type FormEvent } from 'react';

import { SiteMediaField } from '@/components/site-settings/site-media-field';
import { Alert } from '@/components/ui/alert';
import { Button, ButtonLink } from '@/components/ui/button';
import { DualCalendarPicker } from '@/components/ui/dual-calendar-picker';
import { Input } from '@/components/ui/form-control';
import { FormField } from '@/components/ui/form-field';
import { MoneyInput } from '@/components/ui/money-input';
import { Select } from '@/components/ui/select';
import type { AttributeDefinition } from '@/lib/catalog/catalog-attribute-model';
import {
  parseAdminWholeToman,
  toAsciiDigits,
  toPersianDigits,
} from '@/lib/presentation/formatters';
import type { SiteMedia } from '@/lib/site-settings/site-settings-model';
import { GiftAttributeAssignment } from './gift-attribute-assignment';
import { GiftPresetEditor, giftPresetDrafts, giftPresetsFromDrafts } from './gift-preset-editor';

type Settings = components['schemas']['AdminGiftFinderSettingsDto'];
type Configuration = Settings['configuration'];
type OptionSetting = Configuration['options'][number];
type GiftOption = components['schemas']['GiftOptionDto'];
type Group = OptionSetting['group'];
type Priority = Configuration['priorities'][number];
type BudgetBand = Configuration['budgetBands'][number];
type BudgetDraft = Omit<BudgetBand, 'minToman' | 'maxToman'> & {
  minToman: string;
  maxToman: string;
};

const labels: Record<Group, string> = {
  recipient: 'گیرنده',
  occasion: 'مناسبت',
  category: 'دسته',
  style: 'سبک',
};
const tabs = [
  ['general', 'عمومی'],
  ['options', 'گزینه‌ها'],
  ['ranking', 'پیشنهاددهی'],
  ['presets', 'مسیرهای سریع'],
  ['analytics', 'عملکرد'],
] as const;
const firstOption = { value: '', label: 'انتخاب کنید' };
const cardClass =
  'space-y-4 rounded-lg border border-[var(--admin-color-border)] bg-[var(--admin-color-surface)] p-4';

function toDrafts(bands: BudgetBand[]): BudgetDraft[] {
  return bands.map((band) => ({
    ...band,
    minToman: String(band.minToman),
    maxToman: band.maxToman == null ? '' : String(band.maxToman),
  }));
}

function toBands(drafts: BudgetDraft[]): BudgetBand[] {
  return drafts.map((draft) => {
    const minToman = parseAdminWholeToman(draft.minToman);
    const maxToman = parseAdminWholeToman(draft.maxToman);
    if (
      !draft.label.trim() ||
      minToman === null ||
      minToman < 1 ||
      (draft.maxToman.trim() && (maxToman === null || maxToman < minToman))
    ) {
      throw new Error('عنوان و مرزهای بازهٔ بودجه را بررسی کنید.');
    }
    return { ...draft, label: draft.label.trim(), minToman, maxToman };
  });
}

function updateAt<T>(items: readonly T[], index: number, patch: Partial<T>): T[] {
  return items.map((item, current) => (current === index ? { ...item, ...patch } : item));
}

function tehranDate(value: string | undefined) {
  return value
    ? new Intl.DateTimeFormat('sv-SE', {
        timeZone: 'Asia/Tehran',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(new Date(value))
    : '';
}

function dayStart(value: string) {
  return value ? value + 'T00:00:00+03:30' : undefined;
}

function OptionEditor({
  available,
  options,
  disabled,
  update,
  onUploadChange,
}: Readonly<{
  available: Settings['availableOptions'];
  options: OptionSetting[];
  disabled: boolean;
  update: (next: OptionSetting[]) => void;
  onUploadChange: (pending: boolean) => void;
}>) {
  const [group, setGroup] = useState<Group>('recipient');
  const [value, setValue] = useState('');
  const [styleCategory, setStyleCategory] = useState('');
  const [uploaded, setUploaded] = useState<Record<string, SiteMedia>>({});
  const activeOptions = available[group];
  const saved = new Map(
    options.filter((option) => option.group === group).map((option) => [option.value, option]),
  );
  const keyFor = (option: GiftOption) =>
    group === 'category' ? (option.categoryId ?? option.value) : option.value;
  const rank = (option: GiftOption) => saved.get(keyFor(option))?.order ?? Infinity;
  const ordered = [...activeOptions].sort((a, b) => rank(a) - rank(b));
  const selected = ordered.find((item) => keyFor(item) === value);
  const position = ordered.findIndex((item) => keyFor(item) === value);
  const setting = saved.get(value) ?? { group, value, enabled: true };
  const mediaId = setting.mediaId;
  const media = mediaId
    ? (uploaded[mediaId] ??
      (selected?.mediaUrl
        ? {
            id: mediaId,
            url: selected.mediaUrl,
            mimeType: selected.mediaMimeType ?? '',
            altText: selected.mediaAlt ?? null,
          }
        : null))
    : null;

  function setOption(patch: Partial<OptionSetting>) {
    if (!selected) return;
    const index = options.findIndex((option) => option.group === group && option.value === value);
    update(index < 0 ? [...options, { ...setting, ...patch }] : updateAt(options, index, patch));
  }

  function move(direction: number) {
    const next = position + direction;
    if (position < 0 || next < 0 || next >= ordered.length) return;
    const reordered = [...ordered];
    [reordered[position], reordered[next]] = [reordered[next], reordered[position]];
    update([
      ...options.filter(
        (option) =>
          option.group !== group ||
          !activeOptions.some((candidate) => keyFor(candidate) === option.value),
      ),
      ...reordered.map((item, order) => {
        const key = keyFor(item);
        return { ...(saved.get(key) ?? { group, value: key, enabled: true }), order };
      }),
    ]);
  }

  return (
    <section className={cardClass} aria-labelledby="gift-options-heading">
      <h2 id="gift-options-heading" className="font-bold">
        نمایش و ترتیب گزینه‌ها
      </h2>
      <p className="text-sm">برچسب گزینه‌ها از رجیستری و نام دسته‌ها از کاتالوگ خوانده می‌شود.</p>
      <div className="flex flex-wrap gap-2">
        <ButtonLink href="/catalog-attributes" variant="outline" size="sm">
          ویژگی‌های کاتالوگ
        </ButtonLink>
        <ButtonLink href="/categories" variant="outline" size="sm">
          دسته‌بندی‌ها
        </ButtonLink>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <FormField id="gift-option-group" label="گروه">
          {(props) => (
            <Select
              {...props}
              value={group}
              disabled={disabled}
              onValueChange={(next) => {
                const nextGroup = (Object.keys(labels) as Group[]).find((item) => item === next);
                if (nextGroup) {
                  setGroup(nextGroup);
                  setValue('');
                  setStyleCategory('');
                }
              }}
              options={Object.entries(labels).map(([value, label]) => ({ value, label }))}
            />
          )}
        </FormField>
        <FormField id="gift-option-value" label="گزینه">
          {(props) => (
            <Select
              {...props}
              value={value}
              onValueChange={(next) => {
                setValue(next);
                setStyleCategory('');
              }}
              disabled={disabled || !ordered.length}
              options={[
                firstOption,
                ...ordered.map((item) => ({ value: keyFor(item), label: item.label })),
              ]}
            />
          )}
        </FormField>
      </div>
      {!ordered.length && (
        <p className="text-sm">برای این گروه گزینهٔ فعال در کاتالوگ ثبت نشده است.</p>
      )}
      {selected && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={setting.enabled}
                disabled={disabled}
                onChange={(event) => setOption({ enabled: event.target.checked })}
              />
              نمایش در راهنمای هدیه
            </label>
            <span className="text-sm">
              ترتیب {toPersianDigits(position + 1)} از {toPersianDigits(ordered.length)}
            </span>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={disabled || position < 1}
              onClick={() => move(-1)}
            >
              جلوتر
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={disabled || position >= ordered.length - 1}
              onClick={() => move(1)}
            >
              عقب‌تر
            </Button>
          </div>
          {group === 'style' && (
            <div className="space-y-2">
              <FormField
                id="gift-style-category"
                label="محدودکردن سبک به دسته"
                hint="در صورت خالی بودن، سبک برای همهٔ دسته‌ها نمایش داده می‌شود."
              >
                {(props) => (
                  <Select
                    {...props}
                    value={styleCategory}
                    disabled={disabled}
                    onValueChange={setStyleCategory}
                    options={[
                      firstOption,
                      ...available.category.flatMap(({ categoryId, label }) =>
                        categoryId && !setting.categoryIds?.includes(categoryId)
                          ? [{ value: categoryId, label }]
                          : [],
                      ),
                    ]}
                  />
                )}
              </FormField>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={disabled || !styleCategory}
                onClick={() => {
                  setOption({ categoryIds: [...(setting.categoryIds ?? []), styleCategory] });
                  setStyleCategory('');
                }}
              >
                افزودن دسته
              </Button>
              <div className="flex flex-wrap gap-2">
                {setting.categoryIds?.map((id) => (
                  <Button
                    key={id}
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={disabled}
                    onClick={() =>
                      setOption({ categoryIds: setting.categoryIds?.filter((item) => item !== id) })
                    }
                  >
                    حذف{' '}
                    {available.category.find(({ categoryId }) => categoryId === id)?.label ??
                      'دسته'}
                  </Button>
                ))}
              </div>
            </div>
          )}
          <div className="max-w-sm">
            <SiteMediaField
              key={group + ':' + value}
              label={'تصویر ' + selected.label}
              altText={selected.label}
              media={media}
              disabled={disabled}
              aspect="card"
              onPendingChange={onUploadChange}
              onUploaded={(item) => {
                setUploaded((previous) => ({ ...previous, [item.id]: item }));
                setOption({ mediaId: item.id });
              }}
              onClear={mediaId ? () => setOption({ mediaId: null }) : undefined}
            />
            {mediaId && !media && (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={disabled}
                onClick={() => setOption({ mediaId: null })}
              >
                حذف ارجاع تصویر ناموجود
              </Button>
            )}
          </div>
        </div>
      )}
    </section>
  );
}

function BudgetEditor({
  bands,
  update,
  disabled,
}: Readonly<{ bands: BudgetDraft[]; update: (next: BudgetDraft[]) => void; disabled: boolean }>) {
  return (
    <section className={cardClass} aria-labelledby="gift-budget-heading">
      <h2 id="gift-budget-heading" className="font-bold">
        بازه‌های بودجه
      </h2>
      <p className="text-sm">
        ترتیب نمایش از بالا به پایین است. طرفین بازه شامل‌اند و سقف خالی یعنی بدون سقف.
      </p>
      {bands.map((band, index) => (
        <div key={index} className="grid gap-3 rounded-md border p-3 sm:grid-cols-3">
          <FormField id={'budget-label-' + index} label="عنوان بازه" required>
            {(props) => (
              <Input
                {...props}
                value={band.label}
                disabled={disabled}
                maxLength={100}
                onChange={(event) => update(updateAt(bands, index, { label: event.target.value }))}
              />
            )}
          </FormField>
          <FormField id={'budget-min-' + index} label="حداقل (تومان)" required>
            {(props) => (
              <MoneyInput
                {...props}
                wholeToman
                value={band.minToman}
                disabled={disabled}
                onChange={(event) =>
                  update(updateAt(bands, index, { minToman: event.target.value }))
                }
              />
            )}
          </FormField>
          <FormField id={'budget-max-' + index} label="حداکثر (تومان)">
            {(props) => (
              <MoneyInput
                {...props}
                wholeToman
                value={band.maxToman}
                disabled={disabled}
                onChange={(event) =>
                  update(updateAt(bands, index, { maxToman: event.target.value }))
                }
              />
            )}
          </FormField>
          <div className="flex flex-wrap items-center gap-2 sm:col-span-3">
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={band.enabled}
                disabled={disabled}
                onChange={(event) =>
                  update(updateAt(bands, index, { enabled: event.target.checked }))
                }
              />{' '}
              فعال
            </label>
            {([-1, 1] as const).map((direction) => (
              <Button
                key={direction}
                type="button"
                variant="outline"
                size="sm"
                disabled={disabled || index + direction < 0 || index + direction >= bands.length}
                onClick={() => {
                  const next = [...bands];
                  [next[index], next[index + direction]] = [next[index + direction], next[index]];
                  update(next);
                }}
              >
                {direction < 0 ? 'جلوتر' : 'عقب‌تر'}
              </Button>
            ))}
            <Button
              variant="ghost"
              type="button"
              size="sm"
              disabled={disabled}
              onClick={() => update(bands.filter((_, item) => item !== index))}
            >
              حذف بازه
            </Button>
          </div>
        </div>
      ))}
      <Button
        variant="outline"
        type="button"
        disabled={disabled || bands.length >= 20}
        onClick={() => update([...bands, { label: '', minToman: '', maxToman: '', enabled: true }])}
      >
        افزودن بازه
      </Button>
    </section>
  );
}

function PriorityEditor({
  priorities,
  available,
  update,
  disabled,
}: Readonly<{
  priorities: Priority[];
  available: Settings['availableOptions'];
  update: (next: Priority[]) => void;
  disabled: boolean;
}>) {
  return (
    <section className={cardClass} aria-labelledby="gift-priority-heading">
      <h2 id="gift-priority-heading" className="font-bold">
        اولویت نمایش مناسبت‌ها
      </h2>
      <p className="text-sm">
        عدد بزرگ‌تر اولویت بیشتری دارد. بازه از ابتدای روز اول تا ابتدای روز پایان به وقت تهران است.
      </p>
      {priorities.map((rule, index) => (
        <div key={index} className="grid gap-3 rounded-md border p-3 sm:grid-cols-2 lg:grid-cols-3">
          <FormField id={'priority-occasion-' + index} label="مناسبت" required>
            {(props) => (
              <Select
                {...props}
                value={rule.occasion}
                disabled={disabled}
                onValueChange={(occasion) => update(updateAt(priorities, index, { occasion }))}
                options={[firstOption, ...available.occasion]}
              />
            )}
          </FormField>
          <FormField id={'priority-recipient-' + index} label="گیرنده">
            {(props) => (
              <Select
                {...props}
                value={rule.recipient ?? ''}
                disabled={disabled}
                onValueChange={(recipient) =>
                  update(updateAt(priorities, index, { recipient: recipient || undefined }))
                }
                options={[{ value: '', label: 'همهٔ گیرندگان' }, ...available.recipient]}
              />
            )}
          </FormField>
          <FormField id={'priority-value-' + index} label="اولویت (۱ تا ۱۰۰)" required>
            {(props) => (
              <Input
                {...props}
                inputMode="numeric"
                disabled={disabled}
                value={rule.priority || ''}
                onChange={(event) =>
                  update(
                    updateAt(priorities, index, {
                      priority: Number(toAsciiDigits(event.target.value)) || 0,
                    }),
                  )
                }
              />
            )}
          </FormField>
          <fieldset disabled={disabled} className="contents">
            <DualCalendarPicker
              label="آغاز اولویت"
              kind="date"
              value={tehranDate(rule.startsAt)}
              onChange={(day) => update(updateAt(priorities, index, { startsAt: dayStart(day) }))}
            />
            <DualCalendarPicker
              label="پایان اولویت (انحصاری)"
              kind="date"
              value={tehranDate(rule.endsAt)}
              onChange={(day) => update(updateAt(priorities, index, { endsAt: dayStart(day) }))}
            />
          </fieldset>
          <Button
            type="button"
            variant="ghost"
            className="justify-self-start"
            disabled={disabled}
            onClick={() => update(priorities.filter((_, item) => item !== index))}
          >
            حذف اولویت
          </Button>
        </div>
      ))}
      <Button
        type="button"
        variant="outline"
        disabled={disabled || priorities.length >= 60 || !available.occasion.length}
        onClick={() => update([...priorities, { occasion: '', priority: 1 }])}
      >
        افزودن اولویت
      </Button>
    </section>
  );
}

export function GiftFinderSettingsView({
  initial,
  canWrite,
  canAssign,
  canReadPerformance = false,
  definitions,
}: Readonly<{
  initial: Settings;
  canWrite: boolean;
  canAssign: boolean;
  canReadPerformance?: boolean;
  definitions: readonly AttributeDefinition[];
}>) {
  const [data, setData] = useState(initial);
  const [configuration, setConfiguration] = useState(initial.configuration);
  const [drafts, setDrafts] = useState(() => toDrafts(initial.configuration.budgetBands));
  const [presets, setPresets] = useState(() => giftPresetDrafts(initial.configuration.presets));
  const [tab, setTab] = useState<(typeof tabs)[number][0]>('general');
  const [pending, setPending] = useState(false);
  const [uploadPending, setUploadPending] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; message: string }>();
  const disabled = pending || !canWrite || uploadPending;

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (disabled) return;
    setPending(true);
    setFeedback(undefined);
    try {
      const payload: components['schemas']['UpdateGiftFinderSettingsDto'] = {
        ...configuration,
        budgetBands: toBands(drafts),
        presets: giftPresetsFromDrafts(presets),
        expectedRevision: data.revision,
      };
      const response = await fetch('/api/site-settings/gift-finder', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (response.status === 409)
        throw new Error('تنظیمات تغییر کرده است. صفحه را دوباره بارگیری کنید.');
      if (response.status === 400)
        throw new Error('بازه‌ها، تاریخ‌ها، گزینه‌های مرتبط و شناسهٔ مسیرهای سریع را بررسی کنید.');
      if (!response.ok) throw new Error('ذخیرهٔ تنظیمات انجام نشد.');
      const saved = (await response.json()) as Settings;
      setData(saved);
      setConfiguration(saved.configuration);
      setDrafts(toDrafts(saved.configuration.budgetBands));
      setPresets(giftPresetDrafts(saved.configuration.presets));
      setFeedback({ ok: true, message: 'تنظیمات ذخیره شد.' });
    } catch (error) {
      setFeedback({
        ok: false,
        message: error instanceof Error ? error.message : 'ذخیرهٔ تنظیمات انجام نشد.',
      });
    } finally {
      setPending(false);
    }
  }

  const editableTab = tab !== 'analytics';
  return (
    <div className="space-y-4">
      <nav aria-label="بخش‌های تنظیمات راهنمای هدیه" className="flex flex-wrap gap-2">
        {tabs.map(([value, label]) => (
          <Button
            key={value}
            type="button"
            size="sm"
            aria-pressed={tab === value}
            disabled={pending || uploadPending}
            variant={tab === value ? 'primary' : 'outline'}
            onClick={() => setTab(value)}
          >
            {label}
          </Button>
        ))}
      </nav>
      {feedback && (
        <Alert tone={feedback.ok ? 'success' : 'danger'} role={feedback.ok ? 'status' : 'alert'}>
          {feedback.message}
        </Alert>
      )}
      {tab === 'analytics' &&
        (canReadPerformance ? (
          <GiftPerformanceView settings={data} />
        ) : (
          <Alert tone="info">دسترسی خواندن گزارش‌های مالی برای مشاهدهٔ عملکرد لازم است.</Alert>
        ))}
      {editableTab && (
        <form className="space-y-4" onSubmit={(event) => void save(event)}>
          {tab === 'general' && (
            <>
              <section className={cardClass}>
                <label className="flex items-center gap-2 font-semibold">
                  <input
                    type="checkbox"
                    checked={configuration.enabled}
                    disabled={disabled}
                    onChange={(event) =>
                      setConfiguration({ ...configuration, enabled: event.target.checked })
                    }
                  />
                  فعال بودن راهنمای انتخاب هدیه
                </label>
                <ButtonLink variant="outline" size="sm" href="/settings">
                  تنظیمات صفحهٔ اصلی
                </ButtonLink>
              </section>
              <BudgetEditor bands={drafts} update={setDrafts} disabled={disabled} />
            </>
          )}
          {tab === 'options' && (
            <OptionEditor
              available={data.availableOptions}
              options={configuration.options}
              update={(options) => setConfiguration({ ...configuration, options })}
              disabled={disabled}
              onUploadChange={setUploadPending}
            />
          )}
          {tab === 'ranking' && (
            <PriorityEditor
              priorities={configuration.priorities}
              available={data.availableOptions}
              update={(priorities) => setConfiguration({ ...configuration, priorities })}
              disabled={disabled}
            />
          )}
          {tab === 'presets' && (
            <GiftPresetEditor
              drafts={presets}
              available={data.availableOptions}
              media={data.presetMedia ?? []}
              disabled={disabled}
              onChange={setPresets}
              onUploadChange={setUploadPending}
            />
          )}
          {canWrite && (
            <Button type="submit" disabled={disabled}>
              {pending ? 'در حال ذخیره…' : 'ذخیرهٔ تنظیمات'}
            </Button>
          )}
        </form>
      )}
      {tab === 'options' && canAssign && <GiftAttributeAssignment definitions={definitions} />}
    </div>
  );
}
