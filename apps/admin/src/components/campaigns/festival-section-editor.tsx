'use client';

import type { components } from '@hamidian/contracts';
import { SiteMediaField } from '@/components/site-settings/site-media-field';
import { Button } from '@/components/ui/button';
import { DualCalendarPicker } from '@/components/ui/dual-calendar-picker';
import { Input, Textarea } from '@/components/ui/form-control';
import { Select } from '@/components/ui/select';
import { addCampaignSelection, type CampaignTaxonomy } from '@/lib/campaigns/campaign-selection';
import { CampaignDestinationPicker } from './campaign-destination-picker';
import { CampaignProductSearch } from './campaign-product-search';
import { CampaignTaxonomyPicker } from './campaign-taxonomy-picker';

type Section = components['schemas']['FestivalSectionDto'];
type Slide = components['schemas']['FestivalHeroSlideDto'];
type Media = components['schemas']['CampaignMediaDto'];
type Artwork = NonNullable<Section['artwork']>;

type CountdownActivity = components['schemas']['FestivalCountdownActivityDto'];
type SectionDestinations = { value: string; label: string }[];

const mediaFields = [
  ['mediaId', 'desktopAlt', 'تصویر دسکتاپ'],
  ['mobileMediaId', 'mobileAlt', 'تصویر موبایل'],
  ['stillMediaId', 'stillAlt', 'تصویر ثابت جایگزین GIF'],
] as const;

const choiceClass = 'min-h-10 rounded-md border border-[var(--admin-color-border)] px-2';

function ArtworkFields({
  artwork,
  assets,
  update,
  uploaded,
  onPendingChange,
  hero = false,
}: {
  artwork: Artwork;
  assets: Readonly<Record<string, Media>>;
  update: (artwork: Artwork) => void;
  uploaded: (asset: Media) => void;
  onPendingChange: (pending: boolean) => void;
  hero?: boolean;
}) {
  const desktop = assets[artwork.mediaId ?? ''];
  const mobile = assets[artwork.mobileMediaId ?? ''];
  const still = assets[artwork.stillMediaId ?? ''];
  const usesGif = [desktop, mobile].some((media) => media?.mimeType === 'image/gif');
  return (
    <div className="space-y-3">
      <label className="grid gap-1 text-sm">
        شیوهٔ نمایش تصویر
        <Select
          aria-label="شیوهٔ نمایش تصویر"
          className={choiceClass}
          value={artwork.fit ?? 'COVER'}
          onValueChange={(fit) =>
            update({ ...artwork, fit: fit === 'CONTAIN' ? 'CONTAIN' : 'COVER' })
          }
          options={[
            { value: 'COVER', label: 'پرکردن قاب (با برش)' },
            { value: 'CONTAIN', label: 'نمایش کامل تصویر' },
          ]}
        />
      </label>
      <div className="grid gap-3 @lg:grid-cols-3">
        {mediaFields.map(([key, altKey, label]) => {
          const isMobile = key === 'mobileMediaId';
          const isStill = key === 'stillMediaId';
          const media = assets[artwork[key] ?? ''] ?? null;
          const altText = artwork[altKey] ?? media?.altText ?? '';
          const candidate = media ?? (isMobile ? desktop : null);
          const previewMedia = candidate?.mimeType === 'image/gif' && still ? still : candidate;
          const hint = isStill
            ? 'برای GIF، تصویر ثابت لازم است و در حالت کاهش حرکت نمایش داده می‌شود.'
            : isMobile
              ? `${hero ? 'پیشنهاد عرض ۸۰۰ و ارتفاع ۱۰۰۰' : 'پیشنهاد عرض ۸۰۰ و ارتفاع ۶۰۰'} پیکسل. اگر خالی باشد، تصویر دسکتاپ نمایش داده می‌شود.`
              : hero
                ? 'پیشنهاد عرض ۱۶۰۰ و ارتفاع ۹۰۰ پیکسل. برش نهایی با اندازهٔ پنجره تغییر می‌کند.'
                : 'پیشنهاد عرض ۱۵۰۰ و ارتفاع ۵۰۰ پیکسل.';
          return (
            <div key={key} className="min-w-0 space-y-2">
              <label className="grid gap-1 text-xs">
                متن جایگزین برای {label}
                <Input
                  value={altText}
                  maxLength={255}
                  onChange={(event) => update({ ...artwork, [altKey]: event.currentTarget.value })}
                />
              </label>
              <SiteMediaField
                label={label}
                media={media}
                previewMedia={
                  previewMedia
                    ? {
                        ...previewMedia,
                        altText:
                          previewMedia === media
                            ? altText
                            : previewMedia === still
                              ? (artwork.stillAlt ?? still.altText)
                              : (artwork.desktopAlt ?? previewMedia.altText),
                      }
                    : null
                }
                altText={altText}
                uploadUrl="/api/campaigns/media"
                allowCampaignGif={!isStill}
                aspect={
                  hero
                    ? isMobile
                      ? 'festival-hero-mobile'
                      : 'festival-hero-desktop'
                    : isMobile
                      ? 'card'
                      : 'festival-desktop'
                }
                displayFit={artwork.fit === 'CONTAIN' ? 'contain' : 'cover'}
                hint={hint}
                onPendingChange={onPendingChange}
                onUploaded={(asset) => {
                  uploaded(asset);
                  update({ ...artwork, [key]: asset.id });
                }}
                onClear={() => update({ ...artwork, [key]: undefined, [altKey]: undefined })}
              />
            </div>
          );
        })}
      </div>
      {usesGif && !still && (
        <p role="status" className="text-sm">
          برای ذخیرهٔ این بخش، تصویر ثابت جایگزین را بارگذاری کنید.
        </p>
      )}
    </div>
  );
}

function CountdownFields({
  section,
  activities,
  update,
}: {
  section: Section;
  activities: CountdownActivity[];
  update: (section: Section) => void;
}) {
  const countdown = section.countdown ?? { mode: 'FESTIVAL_END' as const };
  return (
    <div className="grid gap-3">
      <label className="grid gap-1 text-sm">
        منبع زمان پایان تایمر
        <Select
          aria-label="منبع زمان پایان تایمر"
          className={choiceClass}
          value={countdown.mode}
          onValueChange={(mode) =>
            update({
              ...section,
              countdown: mode === 'CUSTOM' || mode === 'ACTIVITY_END' ? { mode } : undefined,
            })
          }
          options={[
            { value: 'FESTIVAL_END', label: 'پایان جشنواره' },
            { value: 'ACTIVITY_END', label: 'پایان فعالیت مرتبط' },
            { value: 'CUSTOM', label: 'تاریخ و ساعت اختصاصی' },
          ]}
        />
      </label>
      {countdown.mode === 'ACTIVITY_END' && (
        <label className="grid gap-1 text-sm">
          فعالیت مرتبط تایمر
          <Select
            aria-label="فعالیت مرتبط تایمر"
            className={choiceClass}
            value={countdown.activityId ?? ''}
            onValueChange={(activityId) =>
              update({
                ...section,
                countdown: { mode: 'ACTIVITY_END', activityId: activityId || undefined },
              })
            }
            options={[
              {
                value: '',
                label: activities.length
                  ? 'انتخاب فعالیت مرتبط'
                  : 'فعالیت مرتبطی با زمان معتبر وجود ندارد',
              },
              ...activities.map(({ id, name, endsTehran }) => ({
                value: id,
                label: `${name} · ${endsTehran}`,
              })),
            ]}
          />
        </label>
      )}
      {countdown.mode === 'CUSTOM' && (
        <DualCalendarPicker
          label="زمان پایان اختصاصی تایمر"
          value={countdown.endsTehran ?? ''}
          onChange={(value) =>
            update({ ...section, countdown: { mode: 'CUSTOM', endsTehran: value || undefined } })
          }
        />
      )}
    </div>
  );
}

function SlideFields({
  slide,
  destinations,
  assets,
  update,
  uploaded,
  onPendingChange,
}: {
  slide: Slide;
  destinations: SectionDestinations;
  assets: Readonly<Record<string, Media>>;
  update: (slide: Slide) => void;
  uploaded: (asset: Media) => void;
  onPendingChange: (pending: boolean) => void;
}) {
  return (
    <div className="space-y-3 rounded-lg border border-[var(--admin-color-border)] p-3">
      <div className="grid gap-2 @sm:grid-cols-2">
        <label className="grid gap-1 text-sm">
          عنوان اسلاید
          <Input
            required
            value={slide.title}
            maxLength={100}
            onChange={(e) => update({ ...slide, title: e.currentTarget.value })}
          />
        </label>
        <label className="grid gap-1 text-sm">
          متن اسلاید
          <Input
            value={slide.subtitle ?? ''}
            maxLength={240}
            onChange={(e) => update({ ...slide, subtitle: e.currentTarget.value || undefined })}
          />
        </label>
        <label className="grid gap-1 text-sm">
          متن دکمه
          <Input
            value={slide.actionLabel ?? ''}
            maxLength={80}
            onChange={(e) => update({ ...slide, actionLabel: e.currentTarget.value || undefined })}
          />
        </label>
        <CampaignDestinationPicker
          label="مقصد دکمه"
          sectionDestinations={destinations}
          value={slide.actionPath ?? ''}
          maxLength={220}
          onChange={(path) => update({ ...slide, actionPath: path || undefined })}
        />
      </div>
      <div className="grid gap-3">
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={slide.showText !== false}
            onChange={(event) => update({ ...slide, showText: event.currentTarget.checked })}
          />
          نمایش عنوان و متن روی تصویر
        </label>
        {slide.showText === false && (
          <p className="text-xs">
            عنوان اسلاید برای صفحه‌خوان خوانده می‌شود. از این حالت برای تصویری با متن آماده استفاده
            کنید.
          </p>
        )}
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={slide.showAction !== false}
            onChange={(event) => update({ ...slide, showAction: event.currentTarget.checked })}
          />
          نمایش دکمهٔ اسلاید
        </label>
        <label className="grid gap-1 text-sm">
          پوشش روی تصویر اسلاید
          <Select
            aria-label="پوشش روی تصویر اسلاید"
            className={choiceClass}
            value={slide.overlay ?? 'SOFT'}
            onValueChange={(overlay) =>
              update({
                ...slide,
                overlay: overlay === 'NONE' || overlay === 'STRONG' ? overlay : 'SOFT',
              })
            }
            options={[
              { value: 'NONE', label: 'بدون پوشش' },
              { value: 'SOFT', label: 'پوشش ملایم' },
              { value: 'STRONG', label: 'پوشش پررنگ' },
            ]}
          />
        </label>
      </div>
      <ArtworkFields
        hero
        artwork={slide}
        assets={assets}
        uploaded={uploaded}
        onPendingChange={onPendingChange}
        update={(artwork) => update({ ...slide, ...artwork, mediaId: artwork.mediaId ?? '' })}
      />
    </div>
  );
}

export function FestivalSectionEditor({
  section,
  destinations,
  countdownActivities,
  campaignId,
  taxonomy,
  update,
  assets,
  uploaded,
  onPendingChange,
}: {
  section: Section;
  destinations: SectionDestinations;
  countdownActivities: CountdownActivity[];
  campaignId: string;
  taxonomy?: CampaignTaxonomy;
  update: (section: Section) => void;
  assets: Readonly<Record<string, Media>>;
  uploaded: (asset: Media) => void;
  onPendingChange: (pending: boolean) => void;
}) {
  const entries = section.entries ?? [];
  const slides = section.slides ?? [];
  const entrySection = ['HIGHLIGHTS', 'BUDGET', 'FAQ', 'OFFERS'].includes(section.kind);
  const selectedSource = ['PICKS', 'OFFERS', 'DISCOUNTS', 'LOW_QUOTA', 'CATEGORIES'].includes(
    section.kind,
  );
  const slugs = section.slugs ?? [];
  const productSource = section.productSource ?? 'MANUAL';
  const selectSlugs = (next: string[]) =>
    update({ ...section, slugs: next.length ? next : undefined });

  return (
    <div className="space-y-4">
      <div className="grid gap-3 @sm:grid-cols-2">
        <label className="grid gap-1 text-sm">
          عنوان بخش
          <Input
            required
            maxLength={100}
            value={section.title}
            onChange={(e) => update({ ...section, title: e.currentTarget.value })}
          />
        </label>
        {section.kind !== 'HERO' && section.kind !== 'COUNTDOWN' && (
          <>
            <label className="grid gap-1 text-sm @sm:col-span-2">
              توضیح بخش
              <Textarea
                maxLength={500}
                value={section.description ?? ''}
                placeholder={
                  section.kind === 'INTRO'
                    ? 'خالی بماند تا متن معرفی لندینگ نمایش داده شود'
                    : undefined
                }
                rows={2}
                onChange={(event) =>
                  update({ ...section, description: event.currentTarget.value || undefined })
                }
              />
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={section.highlighted ?? false}
                onChange={(event) =>
                  update({ ...section, highlighted: event.currentTarget.checked })
                }
              />
              استفاده از پس‌زمینهٔ دوم تم
            </label>
          </>
        )}
        {section.kind !== 'PRODUCTS' && (
          <>
            {section.kind !== 'HERO' &&
              section.kind !== 'COUNTDOWN' &&
              section.kind !== 'INTRO' && (
                <label className="grid gap-1 text-sm">
                  چیدمان
                  <Select
                    className="min-h-10 rounded-md border border-[var(--admin-color-border)] px-2"
                    value={section.layout ?? 'GRID'}
                    onValueChange={(value) =>
                      update({
                        ...section,
                        layout: value === 'STRIP' ? 'STRIP' : 'GRID',
                      })
                    }
                    aria-label="چیدمان"
                    options={[
                      { value: 'GRID', label: 'شبکه‌ای' },
                      { value: 'STRIP', label: 'ردیفی' },
                    ]}
                  />
                </label>
              )}
          </>
        )}
        {(section.kind === 'DISCOUNTS' || section.kind === 'LOW_QUOTA') && (
          <label className="grid gap-1 text-sm">
            {section.kind === 'DISCOUNTS' ? 'حداقل درصد تخفیف' : 'حداکثر تعداد باقی‌مانده'}
            <Input
              type="number"
              min={1}
              max={100}
              value={section.threshold ?? ''}
              onChange={(e) =>
                update({
                  ...section,
                  threshold: e.currentTarget.value ? e.currentTarget.valueAsNumber : undefined,
                })
              }
            />
          </label>
        )}
        {selectedSource && (
          <label className="grid gap-1 text-sm">
            حداکثر تعداد نمایش
            <Input
              type="number"
              min={1}
              max={24}
              placeholder="۱۲"
              value={section.itemLimit ?? ''}
              onChange={(event) =>
                update({
                  ...section,
                  itemLimit: event.currentTarget.value
                    ? event.currentTarget.valueAsNumber
                    : undefined,
                })
              }
            />
          </label>
        )}
      </div>

      {section.kind !== 'PRODUCTS' && (
        <details className="space-y-2">
          <summary className="cursor-pointer text-sm">
            زمان‌بندی پیشرفته ·{' '}
            {section.startsTehran || section.endsTehran ? 'اختصاصی' : 'از جشنواره'}
          </summary>
          <div className="grid gap-2 @sm:grid-cols-2">
            {(['startsTehran', 'endsTehran'] as const).map((key) => (
              <DualCalendarPicker
                key={key}
                label={key === 'startsTehran' ? 'زمان آغاز سکشن' : 'زمان پایان سکشن'}
                value={section[key] ?? ''}
                onChange={(value) => update({ ...section, [key]: value || undefined })}
              />
            ))}
          </div>
          <p className="text-xs">با خالی‌گذاشتن هر زمان، مقدار آن از جشنواره گرفته می‌شود.</p>
          {(section.startsTehran || section.endsTehran) && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => update({ ...section, startsTehran: undefined, endsTehran: undefined })}
            >
              استفاده از زمان جشنواره
            </Button>
          )}
        </details>
      )}

      {section.kind === 'COUNTDOWN' && (
        <CountdownFields section={section} activities={countdownActivities} update={update} />
      )}

      {section.kind === 'PICKS' && (
        <label className="grid gap-1 text-sm">
          منبع محصولات منتخب
          <Select
            aria-label="منبع محصولات منتخب"
            className={choiceClass}
            value={productSource}
            onValueChange={(next) =>
              update({
                ...section,
                productSource: next === 'BEST_SELLING' || next === 'MEMBERS' ? next : 'MANUAL',
              })
            }
            options={[
              { value: 'MANUAL', label: 'انتخاب دستی از محصولات جشنواره' },
              { value: 'MEMBERS', label: 'محصولات عضو جشنواره' },
              { value: 'BEST_SELLING', label: 'پرفروش‌های جشنواره' },
            ]}
          />
          {productSource === 'BEST_SELLING' && (
            <span className="text-xs">
              برای نمایش هر محصول، حداقل سه سفارش پرداخت‌شدهٔ واجد شرایط در ۳۰ روز گذشته لازم است.
            </span>
          )}
        </label>
      )}

      {section.kind !== 'HERO' && section.kind !== 'COUNTDOWN' && (
        <details open={section.artwork?.mediaId ? true : undefined}>
          <summary className="mb-2 cursor-pointer text-sm">رسانهٔ بخش</summary>
          <ArtworkFields
            artwork={section.artwork ?? {}}
            assets={assets}
            uploaded={uploaded}
            onPendingChange={onPendingChange}
            update={(artwork) => update({ ...section, artwork })}
          />
        </details>
      )}

      {selectedSource && productSource === 'MANUAL' && (
        <div className="grid gap-2 text-sm">
          {section.kind === 'CATEGORIES' ? (
            <CampaignTaxonomyPicker
              taxonomy={taxonomy ?? { categories: [], brands: [] }}
              kind="categories"
              selected={slugs}
              onChange={selectSlugs}
              max={24}
              campaignId={campaignId}
            />
          ) : (
            <CampaignProductSearch
              selected={slugs}
              campaignId={campaignId}
              withinCampaign
              taxonomy={taxonomy}
              max={24}
              onSelect={(slug) => selectSlugs(addCampaignSelection(slugs, slug, 24))}
              onRemove={(slug) => selectSlugs(slugs.filter((item) => item !== slug))}
            />
          )}
          {section.kind !== 'PICKS' && (
            <span className="text-xs">اگر خالی بماند، از مجموعهٔ کمپین انتخاب می‌شود.</span>
          )}
        </div>
      )}

      {entrySection && (
        <div className="space-y-2">
          {entries.map(({ title, body, maxPriceToman, actionPath }, index) => (
            <div
              key={index}
              className="grid gap-2 rounded-lg border border-[var(--admin-color-border)] p-3"
            >
              <label className="grid gap-1 text-sm">
                عنوان
                <Input
                  required
                  value={title}
                  maxLength={80}
                  onChange={(e) =>
                    update({
                      ...section,
                      entries: entries.map((entry, row) =>
                        row === index ? { ...entry, title: e.currentTarget.value } : entry,
                      ),
                    })
                  }
                />
              </label>
              {section.kind === 'BUDGET' ? (
                <label className="grid gap-1 text-sm">
                  سقف قیمت (تومان)
                  <Input
                    type="number"
                    required
                    min={1}
                    max={2_147_483_647}
                    value={maxPriceToman ?? ''}
                    onChange={(e) =>
                      update({
                        ...section,
                        entries: entries.map((entry, row) =>
                          row === index
                            ? {
                                ...entry,
                                maxPriceToman: e.currentTarget.value
                                  ? e.currentTarget.valueAsNumber
                                  : undefined,
                              }
                            : entry,
                        ),
                      })
                    }
                  />
                </label>
              ) : (
                <label className="grid gap-1 text-sm">
                  {section.kind === 'FAQ' ? 'پاسخ' : 'توضیح'}
                  <Textarea
                    maxLength={500}
                    value={body ?? ''}
                    rows={2}
                    onChange={(e) =>
                      update({
                        ...section,
                        entries: entries.map((entry, row) =>
                          row === index
                            ? {
                                ...entry,
                                body: e.currentTarget.value || undefined,
                              }
                            : entry,
                        ),
                      })
                    }
                  />
                </label>
              )}
              {section.kind === 'OFFERS' && (
                <CampaignDestinationPicker
                  label="مقصد پیشنهاد مکمل"
                  sectionDestinations={destinations}
                  value={actionPath ?? ''}
                  maxLength={220}
                  onChange={(path) =>
                    update({
                      ...section,
                      entries: entries.map((entry, row) =>
                        row === index ? { ...entry, actionPath: path || undefined } : entry,
                      ),
                    })
                  }
                />
              )}
              <Button
                variant="ghost"
                size="sm"
                onClick={() =>
                  update({ ...section, entries: entries.filter((_, row) => row !== index) })
                }
              >
                حذف ردیف
              </Button>
            </div>
          ))}
          {entries.length < 12 && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => update({ ...section, entries: [...entries, { title: '' }] })}
            >
              افزودن ردیف
            </Button>
          )}
        </div>
      )}
      {section.kind === 'HERO' && (
        <div className="space-y-3">
          {slides.map((slide, index) => (
            <div key={index} className="space-y-2">
              <SlideFields
                slide={slide}
                destinations={destinations}
                assets={assets}
                uploaded={uploaded}
                onPendingChange={onPendingChange}
                update={(next) =>
                  update({
                    ...section,
                    slides: slides.map((row, slot) => (slot === index ? next : row)),
                  })
                }
              />
              <Button
                variant="ghost"
                size="sm"
                onClick={() =>
                  update({ ...section, slides: slides.filter((_, slot) => slot !== index) })
                }
              >
                حذف اسلاید
              </Button>
            </div>
          ))}
          {slides.length < 5 && (
            <Button
              variant="outline"
              size="sm"
              onClick={() =>
                update({ ...section, slides: [...slides, { title: '', mediaId: '' }] })
              }
            >
              افزودن اسلاید
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
