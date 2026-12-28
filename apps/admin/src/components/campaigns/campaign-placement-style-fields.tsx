import type { components } from '@hamidian/contracts';
import { useState } from 'react';
import { Input } from '@/components/ui/form-control';
import { FormField } from '@/components/ui/form-field';
import { Select } from '@/components/ui/select';
import { CampaignDestinationPicker } from './campaign-destination-picker';

type Slot = Exclude<components['schemas']['CampaignPlacementDraftDto']['slot'], 'HOME'>;
type Appearance = components['schemas']['CampaignPlacementAppearanceDto'];

const motion = [
  { value: 'DEFAULT', label: 'پیش‌فرض جایگاه' },
  { value: 'NONE', label: 'بدون حرکت' },
  { value: 'SUBTLE', label: 'ملایم' },
  { value: 'EMPHASIS', label: 'برجسته' },
] as const;
const icons = [
  { value: 'DEFAULT', label: 'بدون آیکون' },
  { value: 'STAR', label: 'ستاره' },
  { value: 'TAG', label: 'برچسب' },
] as const;
const mediaFit = [
  { value: 'COVER', label: 'پوشش تمام عرض' },
  { value: 'CONTAIN', label: 'نمایش کامل تصویر' },
] as const;
const overlay = [
  { value: 'NONE', label: 'بدون پوشش' },
  { value: 'SOFT', label: 'نیمه‌تیره' },
  { value: 'STRONG', label: 'تیره' },
] as const;
const ctaStyle = [
  { value: 'LINK', label: 'پیوند متنی' },
  { value: 'SOLID', label: 'دکمهٔ رنگی' },
  { value: 'OUTLINE', label: 'دکمهٔ حاشیه‌دار' },
] as const;

export function readCampaignPlacementStyle(
  slot: Slot,
  text: (name: string) => string,
  festivalPath?: string,
) {
  const read = (name: string) => text(`${slot}-${name}`);
  const useTheme = read('useTheme') === 'on';
  const effect = read('motion');
  const icon = read('icon');
  const opacity = read('textBackgroundOpacity');
  const ctaLabel = read('ctaLabel') || undefined;
  return {
    textColor: useTheme ? undefined : read('textColor') || undefined,
    display: {
      ...(useTheme
        ? { useTheme: true }
        : {
            backgroundColor: read('backgroundColor') || undefined,
            gradientColor: read('gradientColor') || undefined,
          }),
      motion:
        effect === 'NONE' || effect === 'SUBTLE' || effect === 'EMPHASIS' ? effect : undefined,
      ...(slot === 'NAVIGATION'
        ? {
            title: read('title') || undefined,
            borderColor: read('borderColor') || undefined,
            icon: icon === 'STAR' || icon === 'TAG' ? icon : undefined,
          }
        : {
            ...(slot === 'COUNTDOWN'
              ? { showCountdown: read('showCountdown') === 'on' }
              : { title: read('title') || undefined, showText: read('showText') === 'on' }),
            ...(slot === 'HOME_HERO' ? { homePosition: Number(read('homePosition') || '1') } : {}),
            message: read('message') || undefined,
            mediaFit: mediaFit.find(({ value }) => value === read('mediaFit'))?.value,
            overlay: overlay.find(({ value }) => value === read('overlay'))?.value,
            ctaStyle: ctaStyle.find(({ value }) => value === read('ctaStyle'))?.value,
            ctaPath: festivalPath
              ? ctaLabel
                ? festivalPath
                : undefined
              : read('ctaPath') || undefined,
            ctaLabel,
            showCta: read('showCta') === 'on',
            textBackgroundColor: read('textBackgroundColor') || undefined,
            textBackgroundOpacity: opacity ? Number(opacity) : undefined,
          }),
    },
  } satisfies Pick<Appearance, 'textColor' | 'display'>;
}

export function CampaignPlacementStyleFields({
  slot,
  saved,
  inheritByDefault = false,
  festivalPath,
  errors = {},
}: {
  slot: Slot;
  saved?: Appearance;
  inheritByDefault?: boolean;
  festivalPath?: string;
  errors?: Readonly<Record<string, string>>;
}) {
  const display = saved?.display;
  const [useTheme, setUseTheme] = useState(
    display?.useTheme ?? (display ? false : inheritByDefault),
  );
  const navigation = slot === 'NAVIGATION';
  const announcement = slot === 'COUNTDOWN';
  const colors = [
    ['textColor', 'رنگ متن', saved?.textColor],
    ['backgroundColor', 'رنگ پس‌زمینه', display?.backgroundColor],
    ['gradientColor', 'رنگ دوم گرادیان', display?.gradientColor],
    ...(navigation ? [['borderColor', 'رنگ حاشیهٔ آیتم', display?.borderColor] as const] : []),
  ] as const;
  const textFields = navigation
    ? [['title', 'عنوان آیتم منو', display?.title, 64] as const]
    : ([
        ...(!announcement ? [['title', 'عنوان بنر', display?.title, 64] as const] : []),
        ['message', announcement ? 'متن نوار اعلان' : 'متن بنر', display?.message, 180],
        ['ctaLabel', 'متن دکمه', display?.ctaLabel, 64],
        ['ctaPath', 'مسیر دکمه', display?.ctaPath, 220],
      ] as const);
  const options = navigation
    ? [['icon', 'آیکون آیتم منو', icons, display?.icon ?? 'DEFAULT'] as const]
    : ([
        ['mediaFit', 'چیدمان تصویر', mediaFit, display?.mediaFit ?? 'COVER'],
        ['overlay', 'پوشش روی تصویر', overlay, display?.overlay ?? 'NONE'],
        ['ctaStyle', 'ظاهر دکمه', ctaStyle, display?.ctaStyle ?? (announcement ? 'LINK' : 'SOLID')],
      ] as const);

  return (
    <>
      {slot === 'HOME_HERO' && (
        <FormField
          id={`${slot}-homePosition`}
          error={errors[`${slot}-homePosition`]}
          label="شمارهٔ اسلاید در صفحهٔ نخست"
          hint="از ۱ تا ۱۰۰. اگر شماره از تعداد اسلایدها بیشتر باشد، بنر در انتها می‌آید."
        >
          {(control) => (
            <Input
              {...control}
              name={control.id}
              type="number"
              min={1}
              max={100}
              defaultValue={display?.homePosition ?? 1}
            />
          )}
        </FormField>
      )}
      {navigation && festivalPath && (
        <FormField id={`${slot}-ctaPath`} label="مسیر آیتم منو">
          {(control) => <Input {...control} value={festivalPath} dir="ltr" readOnly />}
        </FormField>
      )}
      {textFields.map(([key, label, value, maxLength]) =>
        key === 'ctaPath' && festivalPath ? (
          <FormField key={key} id={`${slot}-${key}`} label={label} error={errors[`${slot}-${key}`]}>
            {(control) => <Input {...control} value={festivalPath} dir="ltr" readOnly />}
          </FormField>
        ) : key === 'ctaPath' ? (
          <CampaignDestinationPicker
            key={key}
            name={`${slot}-${key}`}
            label={label}
            defaultValue={value ?? ''}
            error={errors[`${slot}-${key}`]}
            maxLength={maxLength}
          />
        ) : (
          <FormField key={key} id={`${slot}-${key}`} label={label} error={errors[`${slot}-${key}`]}>
            {(control) => (
              <Input
                {...control}
                name={control.id}
                defaultValue={value ?? ''}
                maxLength={maxLength}
              />
            )}
          </FormField>
        ),
      )}
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          name={`${slot}-useTheme`}
          checked={useTheme}
          onChange={(event) => setUseTheme(event.currentTarget.checked)}
        />
        استفاده از رنگ‌های تم لندینگ
      </label>
      {colors.map(([key, label, value]) => (
        <FormField key={key} id={`${slot}-${key}`} label={label} error={errors[`${slot}-${key}`]}>
          {(control) => (
            <Input
              {...control}
              name={control.id}
              dir="ltr"
              placeholder="#161616"
              maxLength={7}
              pattern="#[0-9a-fA-F]{6}"
              defaultValue={value ?? ''}
              disabled={useTheme && key !== 'borderColor'}
            />
          )}
        </FormField>
      ))}
      <FormField id={`${slot}-motion`} error={errors[`${slot}-motion`]} label="شدت جلوهٔ حرکتی">
        {(control) => (
          <Select
            {...control}
            name={control.id}
            options={motion}
            defaultValue={display?.motion ?? 'DEFAULT'}
          />
        )}
      </FormField>
      {options.map(([key, label, choices, value]) => (
        <FormField key={key} id={`${slot}-${key}`} label={label} error={errors[`${slot}-${key}`]}>
          {(control) => (
            <Select {...control} name={control.id} options={choices} defaultValue={value} />
          )}
        </FormField>
      ))}
      {!navigation && (
        <>
          <FormField
            id={`${slot}-textBackgroundColor`}
            error={errors[`${slot}-textBackgroundColor`]}
            label="رنگ پشت نوشته"
          >
            {(control) => (
              <Input
                {...control}
                name={control.id}
                dir="ltr"
                placeholder="#161616"
                maxLength={7}
                pattern="#[0-9a-fA-F]{6}"
                defaultValue={display?.textBackgroundColor}
              />
            )}
          </FormField>
          <FormField
            id={`${slot}-textBackgroundOpacity`}
            error={errors[`${slot}-textBackgroundOpacity`]}
            label="درصد پوشش پشت نوشته"
            hint="از ۰ تا ۱۰۰. صفر پس‌زمینهٔ نوشته را حذف می‌کند."
          >
            {(control) => (
              <Input
                {...control}
                name={control.id}
                type="number"
                min={0}
                max={100}
                defaultValue={display?.textBackgroundOpacity}
              />
            )}
          </FormField>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              name={`${slot}-showCta`}
              defaultChecked={display?.showCta !== false}
            />
            نمایش دکمه
          </label>
          {!announcement && (
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                name={`${slot}-showText`}
                defaultChecked={display?.showText !== false}
              />
              نمایش عنوان و متن بنر
            </label>
          )}
        </>
      )}
      {announcement && (
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            name={`${slot}-showCountdown`}
            defaultChecked={display?.showCountdown !== false}
          />
          نمایش شمارش معکوس تا پایان جشنواره
        </label>
      )}
    </>
  );
}
