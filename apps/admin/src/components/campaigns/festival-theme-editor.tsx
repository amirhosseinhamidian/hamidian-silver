'use client';

import type { components } from '@hamidian/contracts';
import { useEffect, useState, type CSSProperties } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTrigger } from '@/components/ui/dialog';
import { useCampaignSelection } from '@/lib/campaigns/campaign-selection';
import { FestivalThemeFields, type FestivalTheme } from './festival-theme-fields';

type Contrast = components['schemas']['FestivalThemeContrastDto'];
const contrastLabels: Record<Contrast['issues'][number]['area'], string> = {
  PAGE_TEXT: 'رنگ متن روی پس‌زمینه، سطح یا گرادیان خوانا نیست.',
  CARD_TEXT: 'متن کارت روی سطح کارت خوانا نیست.',
  DISCOUNT_BADGE: 'نوشتهٔ نشان تخفیف روی رنگ نشان خوانا نیست.',
  FESTIVAL_BADGE: 'نوشتهٔ برچسب جشنواره روی رنگ برچسب خوانا نیست.',
  PRICE: 'رنگ قیمت ویژه روی سطح کارت خوانا نیست.',
  CARD_ACTION: 'نوشتهٔ دکمه یا آیکون علاقه‌مندی روی زمینهٔ خود خوانا نیست.',
  QUOTA: 'رنگ نوار سهمیه از سطح کارت به‌اندازهٔ کافی متمایز نیست.',
  CARD_BORDER: 'حاشیهٔ کارت از سطح کارت به‌سختی تشخیص داده می‌شود.',
  HOVER_BORDER: 'تفاوت رنگ حاشیهٔ عادی و حالت اشاره‌گر کم است.',
};

function FestivalThemeSample({
  theme,
  mobile,
  slide,
}: {
  theme: FestivalTheme;
  mobile: boolean;
  slide: number;
}) {
  const { card, foreground, background, accent, decoration } = theme;
  const surface = card?.surface ?? theme.surface;
  const action = card?.action ?? foreground;
  const pattern =
    decoration === 'DOTS'
      ? `radial-gradient(circle, ${accent}24 1px, transparent 1px)`
      : decoration === 'LINES'
        ? `repeating-linear-gradient(135deg, transparent 0 22px, ${accent}18 22px 23px)`
        : undefined;
  const style = {
    '--sample-card-border': card?.border ?? accent,
    '--sample-card-hover': card?.hoverEmphasis === false ? (card?.border ?? accent) : action,
    backgroundColor: background,
    color: foreground,
    backgroundImage: [
      pattern,
      theme.gradient
        ? `linear-gradient(180deg in srgb, ${theme.gradient}, transparent 40%)`
        : undefined,
    ]
      .filter(Boolean)
      .join(', '),
    backgroundSize: decoration === 'DOTS' ? '18px 18px, 100% 100%' : undefined,
  } as CSSProperties;
  const filled = (color: string) => ({ color: surface, backgroundColor: color });

  return (
    <div
      className="min-w-0 space-y-3 rounded-lg border border-[var(--admin-color-border)] p-3"
      style={style}
      data-theme-sample={mobile ? 'mobile' : 'desktop'}
    >
      <div className={mobile ? 'space-y-1 py-2' : 'space-y-1 px-2 py-4'}>
        <p className={mobile ? 'text-sm font-bold' : 'text-xl font-bold'}>
          {slide === 0 ? 'جشنوارهٔ فروش' : 'زیورآلات نقره'}
        </p>
        <p className="text-xs">پیشنهادهای منتخب گالری</p>
      </div>
      <div className={mobile ? 'grid gap-2' : 'grid grid-cols-2 gap-3'}>
        {(mobile ? ['انگشتر نقره'] : ['انگشتر نقره', 'گردنبند نقره']).map((product) => (
          <article
            key={product}
            className={`min-w-0 space-y-2 rounded-md border border-[var(--sample-card-border)] hover:border-[var(--sample-card-hover)] focus-within:border-[var(--sample-card-hover)] ${card?.density === 'COMPACT' ? 'p-2' : 'p-3'} ${card?.shadow === 'SOFT' ? 'shadow-md' : ''}`}
            style={{ backgroundColor: surface }}
          >
            <div className="flex flex-wrap items-center gap-1">
              <span
                className="rounded-full px-2 py-0.5 text-[0.6875rem]"
                style={filled(card?.discount ?? foreground)}
              >
                ۲۰٪
              </span>
              <span
                className="rounded-full px-2 py-0.5 text-[0.6875rem]"
                style={filled(card?.tag ?? foreground)}
              >
                جشنواره
              </span>
            </div>
            <p className="text-xs font-semibold">{product}</p>
            {card?.showDescription !== false && (
              <p className="text-[0.6875rem]">نقرهٔ ۹۲۵ با پرداخت براق</p>
            )}
            <p className="text-xs font-bold" style={{ color: card?.price ?? foreground }}>
              ۱٬۶۰۰٬۰۰۰ تومان
            </p>
            <div
              aria-label="نمونهٔ نوار سهمیه"
              role="progressbar"
              aria-valuenow={40}
              className="h-1.5 overflow-hidden rounded-full border"
              style={{ borderColor: card?.quota ?? foreground }}
            >
              <div
                className="h-full w-2/5"
                style={{ backgroundColor: card?.quota ?? foreground }}
              />
            </div>
            <div className="flex flex-wrap gap-1">
              <span
                className="rounded border border-transparent px-2 py-1 text-[0.6875rem] hover:underline"
                style={filled(action)}
              >
                مشاهدهٔ محصول
              </span>
              <span
                role="img"
                aria-label="آیکون علاقه‌مندی"
                className="rounded border border-current px-1.5 text-sm"
                style={{ color: action }}
              >
                ♡
              </span>
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}

function FestivalThemeDevices({ theme }: { theme: FestivalTheme }) {
  const [slide, setSlide] = useState(0);
  const [paused, setPaused] = useState(false);
  const changeSlide = () => setSlide((value) => (value + 1) % 2);

  useEffect(() => {
    if (
      theme.motion !== 'SOFT' ||
      paused ||
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    )
      return;
    const interval = window.setInterval(changeSlide, 6000);
    return () => window.clearInterval(interval);
  }, [theme.motion, paused]);

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="outline" onClick={changeSlide}>
          اسلاید بعدی نمونه
        </Button>
        {theme.motion === 'SOFT' && (
          <Button size="sm" variant="outline" onClick={() => setPaused((value) => !value)}>
            {paused ? 'ادامهٔ حرکت نمونه' : 'توقف حرکت نمونه'}
          </Button>
        )}
      </div>
      <div className="grid gap-3 md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <figure className="min-w-0 space-y-2">
          <figcaption className="text-sm font-semibold">دسکتاپ</figcaption>
          <FestivalThemeSample theme={theme} mobile={false} slide={slide} />
        </figure>
        <figure className="mx-auto w-full max-w-[19rem] min-w-0 space-y-2 md:max-w-none">
          <figcaption className="text-sm font-semibold">موبایل</figcaption>
          <FestivalThemeSample theme={theme} mobile slide={slide} />
        </figure>
      </div>
    </div>
  );
}

export function useFestivalThemeContrast(theme: FestivalTheme | null) {
  return useCampaignSelection<Contrast>(
    theme ? '/api/festival-themes/contrast' : null,
    250,
    theme ? JSON.stringify(theme) : undefined,
  );
}

export function FestivalThemeEditor({
  theme,
  onChange,
  onReset,
  contrast,
}: {
  theme: FestivalTheme;
  onChange: (theme: FestivalTheme) => void;
  onReset?: () => void;
  contrast: ReturnType<typeof useFestivalThemeContrast>;
}) {
  const issues = contrast.data?.issues ?? [];
  const blockers = issues.filter(({ severity }) => severity === 'BLOCKER');
  const warnings = issues.filter(({ severity }) => severity === 'WARNING');
  return (
    <section aria-label="ویرایشگر تم" className="space-y-4">
      <FestivalThemeFields theme={theme} onChange={onChange} />
      <div aria-live="polite" aria-busy={contrast.loading} className="space-y-2">
        {contrast.failed && (
          <Alert
            tone="warning"
            className="flex-wrap"
            action={
              <Button size="sm" variant="outline" onClick={contrast.retry}>
                تلاش دوباره
              </Button>
            }
          >
            بررسی کنتراست در دسترس نبود. سرور رنگ‌ها را هنگام ذخیره بررسی می‌کند.
          </Alert>
        )}
        {blockers.length > 0 && (
          <Alert tone="danger" title="برای ذخیره، کنتراست را اصلاح کنید">
            <ul className="list-disc ps-4">
              {blockers.map(({ area }) => (
                <li key={area}>{contrastLabels[area]}</li>
              ))}
            </ul>
          </Alert>
        )}
        {warnings.length > 0 && (
          <Alert tone="warning" title="هشدار کنتراست">
            <ul className="list-disc ps-4">
              {warnings.map(({ area }) => (
                <li key={area}>{contrastLabels[area]}</li>
              ))}
            </ul>
          </Alert>
        )}
      </div>
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold">پیش‌نمایش زندهٔ تم</h3>
          <div className="flex flex-wrap gap-2">
            {onReset && (
              <Button variant="ghost" size="sm" onClick={onReset}>
                بازنشانی تم
              </Button>
            )}
            <Dialog>
              <DialogTrigger asChild>
                <Button variant="outline" size="sm">
                  پیش‌نمایش تمام‌صفحه
                </Button>
              </DialogTrigger>
              <DialogContent
                title="پیش‌نمایش تمام‌صفحهٔ تم"
                className="!inset-0 !top-0 !h-[100dvh] !max-h-none !w-full !max-w-none !translate-x-0 !translate-y-0 !rounded-none"
              >
                <div className="mx-auto max-w-6xl">
                  <FestivalThemeDevices theme={theme} />
                </div>
              </DialogContent>
            </Dialog>
          </div>
        </div>
        <FestivalThemeDevices theme={theme} />
      </div>
    </section>
  );
}
