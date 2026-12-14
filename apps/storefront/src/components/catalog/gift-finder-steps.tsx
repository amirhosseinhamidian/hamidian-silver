import { useId, useState } from 'react';
import {
  FiBriefcase,
  FiCheck,
  FiChevronDown,
  FiEdit2,
  FiGift,
  FiHeart,
  FiRefreshCw,
  FiUser,
  FiUsers,
  FiWatch,
} from 'react-icons/fi';
import { StorefrontImage } from '@/components/media/storefront-image';
import { Button } from '@/components/ui/button';
import { type GiftOption, maxGiftSelections } from '@/lib/catalog/gift-finder';
import { cn } from '@/lib/ui/cn';

export const giftSteps = ['گیرنده و مناسبت', 'بودجه', 'نوع هدیه و سلیقه'] as const;
const persianNumbers = new Intl.NumberFormat('fa-IR');
type GridKind = 'recipient' | 'occasion' | 'image';

const columns: Record<GridKind, string> = {
  recipient: 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-4',
  occasion: 'grid-cols-3 sm:grid-cols-4 lg:grid-cols-5',
  image: 'grid-cols-2 sm:grid-cols-3',
};
function ChoiceIcon({ option, kind }: Readonly<{ option: GiftOption; kind: GridKind }>) {
  const value = option.value.replace(/^recipient:/, '');
  const icon = {
    'aria-hidden': true,
    className: kind === 'image' ? 'size-7 opacity-60' : 'size-4 shrink-0',
  };
  if (option.watchCategory) return <FiWatch {...icon} />;
  if (kind !== 'recipient') return <FiGift {...icon} />;
  if (value === 'partner') return <FiHeart {...icon} />;
  if (value === 'friend' || value === 'other') return <FiUsers {...icon} />;
  if (value === 'colleague') return <FiBriefcase {...icon} />;
  return <FiUser {...icon} />;
}

function OptionPhoto({ option }: Readonly<{ option: GiftOption }>) {
  return (
    <span
      className="flex aspect-[2/1] w-full items-center justify-center overflow-hidden bg-[var(--sf-color-surface-emphasis)]"
      aria-hidden="true"
    >
      {option.mediaUrl && option.mediaMimeType?.startsWith('image/') ? (
        <StorefrontImage
          src={option.mediaUrl}
          alt=""
          width={480}
          height={240}
          sizes="(min-width: 640px) 220px, 45vw"
          className="h-full w-full object-cover"
        />
      ) : (
        <ChoiceIcon option={option} kind="image" />
      )}
    </span>
  );
}

export function GiftOptionGrid({
  title,
  hint,
  options,
  selected,
  onChoice,
  noPreference,
  kind,
  multiple = false,
  hideLegend = false,
  limit,
  moreLabel = 'مشاهدهٔ گزینه‌های بیشتر',
}: Readonly<{
  title: string;
  hint?: string;
  options: readonly GiftOption[];
  selected?: readonly string[];
  onChoice: (value: string | null) => void;
  noPreference: string;
  kind: GridKind;
  multiple?: boolean;
  hideLegend?: boolean;
  limit?: number;
  moreLabel?: string;
}>) {
  const id = useId();
  const [expanded, setExpanded] = useState(false);
  const isIndependent = ({ value }: GiftOption) =>
    kind === 'occasion' && (value === 'no-occasion' || value === 'other');
  const primary = options.filter((option) => !isIndependent(option));
  const independent = options.filter(isIndependent);
  const shown =
    expanded || limit === undefined
      ? primary
      : primary.filter(({ value }, index) => index < limit || selected?.includes(value));
  const maxReached = multiple && (selected?.length ?? 0) >= maxGiftSelections;

  function card(option: GiftOption) {
    const pressed = selected?.includes(option.value) ?? false;
    return (
      <Button
        key={option.value}
        aria-pressed={pressed}
        disabled={maxReached && !pressed}
        variant="outline"
        onClick={() => onChoice(option.value)}
        className={cn(
          'relative min-w-0 scroll-mb-28 overflow-hidden whitespace-normal text-center leading-5',
          kind === 'image' ? 'flex-col gap-0 p-0!' : 'gap-1 px-2! py-2 sm:px-3!',
          !pressed && 'border-[var(--sf-color-border)]!',
          pressed &&
            'border-[var(--sf-color-ink)]! bg-[var(--sf-color-surface-emphasis)]! font-semibold',
        )}
      >
        {kind === 'image' ? (
          <OptionPhoto option={option} />
        ) : kind === 'recipient' ? (
          <ChoiceIcon option={option} kind={kind} />
        ) : null}
        <span
          className={cn(
            'min-w-0 break-words',
            kind === 'image' && 'flex min-h-11 items-center px-2 py-1',
          )}
        >
          {option.label}
        </span>
        {pressed && (
          <span
            className={
              kind === 'image'
                ? 'absolute end-2 top-2 grid size-6 place-items-center rounded-full bg-[var(--sf-color-ink)] text-white'
                : 'grid shrink-0 place-items-center'
            }
          >
            <FiCheck aria-hidden="true" />
          </span>
        )}
      </Button>
    );
  }

  return (
    <fieldset className="min-w-0">
      <legend
        className={hideLegend ? 'sr-only' : 'max-w-full text-lg font-bold leading-7 sm:text-xl'}
      >
        {title}
      </legend>
      {hint && <p className="mt-1 text-sm leading-6 text-[var(--sf-color-muted)]">{hint}</p>}
      <div id={id} className={cn('mt-3 grid gap-2 sm:gap-3', columns[kind])}>
        {shown.map(card)}
        {independent.map(card)}
      </div>
      {shown.length === 0 && independent.length === 0 && (
        <p className="mt-2 text-sm text-[var(--sf-color-muted)]">
          برای این بخش هنوز گزینه‌ای ثبت نشده است.
        </p>
      )}
      {limit !== undefined && primary.length > limit && (
        <Button
          variant="ghost"
          className="mt-1 px-1 text-[var(--sf-color-muted)]"
          aria-expanded={expanded}
          aria-controls={id}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? 'نمایش کمتر' : moreLabel}
          <FiChevronDown aria-hidden="true" className={expanded ? 'rotate-180' : ''} />
        </Button>
      )}
      <Button
        variant="outline"
        aria-pressed={selected?.length === 0}
        className={cn(
          'mt-2 w-full scroll-mb-28 whitespace-normal',
          selected?.length === 0 &&
            'border-[var(--sf-color-ink)]! bg-[var(--sf-color-surface-emphasis)]! font-semibold',
        )}
        onClick={() => onChoice(null)}
      >
        {kind === 'image' && <FiGift aria-hidden="true" className="shrink-0" />}
        {noPreference}
        {selected?.length === 0 && <FiCheck aria-hidden="true" className="shrink-0" />}
      </Button>
    </fieldset>
  );
}

export function GiftStepProgress({
  step,
  reached,
  onEdit,
}: Readonly<{ step: number; reached: number; onEdit: (step: number) => void }>) {
  return (
    <div className="flex items-center gap-2 rounded-[var(--sf-radius-md)] bg-[var(--sf-color-surface)] p-2 sm:gap-4 sm:px-4">
      <div className="relative min-w-0 grow">
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-[16.66%] top-4 h-px bg-[var(--sf-color-border-strong)]"
        />
        <ol aria-label="مراحل انتخاب هدیه" className="grid grid-cols-3">
          {giftSteps.map((label, index) => (
            <li
              key={label}
              aria-current={step === index ? 'step' : undefined}
              className="relative min-w-0"
            >
              <button
                type="button"
                onClick={() => onEdit(index)}
                disabled={index > reached}
                className="flex h-full min-h-11 w-full min-w-0 flex-col items-center justify-start gap-1 whitespace-normal rounded-none px-1 py-1 text-center text-[0.67rem] leading-4 disabled:opacity-70 sm:text-xs"
              >
                <span
                  className={cn(
                    'grid size-6 shrink-0 place-items-center rounded-full border border-[var(--sf-color-border-strong)] bg-[var(--sf-color-canvas)]',
                    index <= step &&
                      'border-[var(--sf-color-ink)] bg-[var(--sf-color-ink)] text-white',
                  )}
                >
                  {index < step ? (
                    <FiCheck aria-hidden="true" />
                  ) : (
                    <span aria-hidden="true">{persianNumbers.format(index + 1)}</span>
                  )}
                </span>
                <span
                  className={cn(
                    'text-[0.6rem] leading-[0.85rem] font-normal sm:text-xs sm:leading-4',
                    step === index && 'sm:font-semibold',
                  )}
                >
                  {label}
                </span>
              </button>
            </li>
          ))}
        </ol>
      </div>
      <span className="shrink-0 rounded-full bg-[var(--sf-color-surface-emphasis)] px-2 py-1 text-[0.65rem] font-semibold sm:px-3 sm:text-xs">
        مرحلهٔ {persianNumbers.format(step + 1)} از ۳
      </span>
    </div>
  );
}

export type GiftSummaryItem = Readonly<{
  title: string;
  value?: string;
  values?: readonly string[];
  step: number;
  target?: 'occasion' | 'style';
}>;

export function GiftChoicesSummary({
  items,
  onEdit,
  onReset,
}: Readonly<{
  items: readonly GiftSummaryItem[];
  onEdit: (step: number) => void;
  onReset: () => void;
}>) {
  const answered = items.some(({ value }) => Boolean(value));
  return (
    <aside
      aria-label="انتخاب‌های شما"
      className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 rounded-[var(--sf-radius-md)] bg-[var(--sf-color-surface)] px-3 py-1 lg:block lg:p-5"
    >
      <div className="flex items-center gap-2 font-semibold">
        <FiGift aria-hidden="true" className="shrink-0" />
        <h2 className="text-sm lg:text-base">انتخاب‌های شما</h2>
      </div>
      <dl className="col-span-2 row-start-2 flex flex-wrap gap-x-2 text-xs lg:mt-2 lg:flex-col lg:gap-0">
        {items.map(({ title, value, step: target }) => (
          <div
            key={title}
            className={cn(
              'min-w-0 lg:flex lg:min-h-11 lg:items-center lg:gap-1 lg:border-b lg:border-[var(--sf-color-border)]',
              !value && 'hidden lg:flex',
            )}
          >
            <dt className="sr-only shrink-0 text-[var(--sf-color-muted)] lg:not-sr-only">
              {title}
            </dt>
            <dd className="min-w-0">
              {value ? (
                <Button
                  variant="ghost"
                  aria-label={`ویرایش ${title}، ${value}`}
                  onClick={() => onEdit(target)}
                  className="min-h-11 min-w-0 gap-1 whitespace-normal break-words px-1.5! py-1 text-start lg:px-0!"
                >
                  <span className="text-xs">{value}</span>
                  <FiEdit2 aria-hidden="true" className="shrink-0" />
                </Button>
              ) : (
                <span>هنوز انتخاب نشده</span>
              )}
            </dd>
          </div>
        ))}
      </dl>
      {answered && (
        <Button variant="ghost" onClick={onReset} className="col-start-2 row-start-1 px-0! lg:mt-3">
          <FiRefreshCw aria-hidden="true" /> <span className="text-xs">شروع دوباره</span>
        </Button>
      )}
    </aside>
  );
}
