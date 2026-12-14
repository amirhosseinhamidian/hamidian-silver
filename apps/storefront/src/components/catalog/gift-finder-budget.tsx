import { FiCheck, FiChevronDown } from 'react-icons/fi';
import { useState, type KeyboardEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/form-control';
import { FormField } from '@/components/ui/form-field';
import {
  maxGiftBudgetToman,
  readGiftBudget,
  type ManagedGiftFinder,
} from '@/lib/catalog/gift-finder';
import { formatTomanPrice } from '@/lib/catalog/presentation';
import { cn } from '@/lib/ui/cn';
import styles from './gift-finder-budget.module.css';

export type GiftBudgetChoice = number | 'custom' | 'open' | undefined;
export type GiftBudgetDraft = { minimum: string; maximum: string };

export const giftBudgetNumber = new Intl.NumberFormat('fa-IR');
export const emptyGiftBudget = { minimum: '', maximum: '' };
const optionClass =
  'relative min-h-14 whitespace-normal border-[var(--sf-color-border)] px-3 text-center leading-5 sm:text-base';

const selectedClass =
  'border-[var(--sf-color-ink)]! bg-[var(--sf-color-surface-emphasis)]! font-semibold';

export function giftBudgetBounds(draft: GiftBudgetDraft) {
  const minimum = draft.minimum.trim() ? readGiftBudget(draft.minimum) : undefined;
  const maximum = readGiftBudget(draft.maximum);
  return {
    minimum,
    maximum,
    valid: minimum !== null && maximum !== null && (minimum === undefined || minimum <= maximum),
  };
}

function BudgetSliders({
  draft,
  ceiling,
  onChange,
}: Readonly<{
  draft: GiftBudgetDraft;
  ceiling: number;
  onChange: (draft: GiftBudgetDraft) => void;
}>) {
  const lower = readGiftBudget(draft.minimum) ?? 0;
  const upper = readGiftBudget(draft.maximum) ?? ceiling;
  const from = Math.min(lower, upper);
  const to = Math.max(lower, upper);
  const thumbStep = Math.max(1000, Math.round(ceiling / 200_000) * 1000);

  function change(minimumThumb: boolean, value: number) {
    if (minimumThumb) {
      onChange({
        minimum: value === 0 ? '' : giftBudgetNumber.format(Math.min(value, to)),
        maximum: giftBudgetNumber.format(to),
      });
    } else {
      onChange({
        minimum: from === 0 ? '' : giftBudgetNumber.format(from),
        maximum: giftBudgetNumber.format(Math.min(ceiling, Math.max(1, from, value))),
      });
    }
  }

  function onKey(event: KeyboardEvent<HTMLInputElement>, minimumThumb: boolean) {
    const direction = ['ArrowRight', 'ArrowDown'].includes(event.key)
      ? -1
      : ['ArrowLeft', 'ArrowUp'].includes(event.key)
        ? 1
        : 0;
    if (direction === 0) return;
    event.preventDefault();
    const next = (minimumThumb ? from : to) + direction * thumbStep;
    change(minimumThumb, Math.max(0, Math.min(ceiling, next)));
  }

  return (
    <div
      className={styles.range}
      dir="rtl"
      role="group"
      aria-label="تنظیم بازه با لغزنده"
      data-overlap={from === to || undefined}
    >
      <div className={styles.track} aria-hidden="true">
        <span
          className={styles.fill}
          style={{
            insetInlineStart: `${(100 * from) / ceiling}%`,
            insetInlineEnd: `${100 - (100 * to) / ceiling}%`,
          }}
        />
      </div>
      <input
        className={styles.thumb}
        type="range"
        min={0}
        max={ceiling}
        step={1}
        value={from}
        aria-label="لغزندهٔ حداقل بودجه"
        aria-valuetext={from === 0 ? 'بدون حداقل' : formatTomanPrice(from)}
        onChange={(event) => change(true, Number(event.currentTarget.value))}
        onKeyDown={(event) => onKey(event, true)}
      />
      <input
        className={cn(styles.thumb, styles.upperThumb)}
        type="range"
        min={0}
        max={ceiling}
        step={1}
        value={to}
        aria-label="لغزندهٔ حداکثر بودجه"
        aria-valuetext={formatTomanPrice(to)}
        onChange={(event) => change(false, Number(event.currentTarget.value))}
        onKeyDown={(event) => onKey(event, false)}
      />
    </div>
  );
}

export function GiftFinderBudget({
  bands,
  choice,
  draft,
  expanded,
  showError,
  onChoose,
  onToggle,
  onDraft,
}: Readonly<{
  bands: readonly ManagedGiftFinder['budgetBands'][number][];
  choice: GiftBudgetChoice;
  draft: GiftBudgetDraft;
  expanded: boolean;
  showError: boolean;
  onChoose: (choice: GiftBudgetChoice) => void;
  onToggle: () => void;
  onDraft: (draft: GiftBudgetDraft) => void;
}>) {
  const parsed = giftBudgetBounds(draft);
  // Typing can extend the range. Dragging a thumb keeps the current scale.
  const [ceiling, setCeiling] = useState(() =>
    Math.min(
      maxGiftBudgetToman,
      Math.max(
        1_000_000,
        ...bands.map(({ minToman, maxToman }) => maxToman ?? minToman),
        parsed.minimum ?? 0,
        parsed.maximum ?? 0,
      ),
    ),
  );
  const minimumError = showError && parsed.minimum === null;
  const maximumError = showError && !minimumError && !parsed.valid;

  function budgetButton(label: string, value: GiftBudgetChoice) {
    const selected = choice === value;
    return (
      <Button
        key={value}
        variant="outline"
        className={cn(optionClass, selected && selectedClass)}
        aria-pressed={selected}
        onClick={() => onChoose(value)}
      >
        <span>{label}</span>
        {selected && <FiCheck aria-hidden="true" className="shrink-0" />}
      </Button>
    );
  }

  return (
    <div className="space-y-5">
      <p className="text-sm leading-6 text-[var(--sf-color-muted)]">
        با انتخاب بودجه، پیشنهادها به بازهٔ مدنظر شما محدود می‌شوند.
      </p>
      <div className="grid grid-cols-2 gap-2 sm:gap-3" role="group" aria-label="بازه‌های بودجه">
        {bands.map(({ label }, index) => budgetButton(label, index))}
        {budgetButton('بودجه مشخصی ندارم', 'open')}
      </div>
      <div className="space-y-3 rounded-[var(--sf-radius-md)] bg-[var(--sf-color-surface)] p-3 sm:p-4">
        <h3 className="text-base font-bold">بودجهٔ دلخواه</h3>
        <Button
          className="w-full justify-between"
          variant="outline"
          aria-expanded={expanded}
          aria-controls="gift-custom-budget"
          onClick={onToggle}
        >
          تعیین بازهٔ دلخواه
          <FiChevronDown aria-hidden="true" className={expanded ? 'rotate-180' : ''} />
        </Button>
        {choice === 'custom' && parsed.valid && (
          <p className="text-xs font-medium" role="status">
            بازهٔ دلخواه انتخاب شده است.
          </p>
        )}
        <div id="gift-custom-budget" hidden={!expanded}>
          {expanded && (
            <>
              <div className="grid grid-cols-2 gap-2 sm:gap-4">
                {(['minimum', 'maximum'] as const).map((field) => {
                  const isMinimum = field === 'minimum';
                  return (
                    <FormField
                      key={field}
                      id={`gift-budget-${field}`}
                      label={isMinimum ? 'حداقل بودجه (تومان)' : 'حداکثر بودجه (تومان)'}
                      error={
                        isMinimum
                          ? minimumError
                            ? 'حداقل بودجه را به تومان وارد کنید.'
                            : undefined
                          : maximumError
                            ? parsed.maximum === null
                              ? 'بودجه را به تومان و به‌صورت عدد صحیح معتبر وارد کنید.'
                              : 'حداکثر بودجه باید برابر یا بیشتر از حداقل باشد.'
                            : undefined
                      }
                    >
                      {(props) => (
                        <Input
                          {...props}
                          className="min-w-0 scroll-mb-28"
                          inputMode="numeric"
                          maxLength={18}
                          value={draft[field]}
                          onChange={(event) => {
                            const raw = event.currentTarget.value;
                            const amount = readGiftBudget(raw);
                            if (amount !== null) setCeiling((limit) => Math.max(limit, amount));
                            onDraft({ ...draft, [field]: raw });
                          }}
                          onBlur={(event) => {
                            const value = readGiftBudget(event.currentTarget.value);
                            if (value === null) return;
                            const formatted = giftBudgetNumber.format(value);
                            if (formatted !== draft[field])
                              onDraft({ ...draft, [field]: formatted });
                          }}
                        />
                      )}
                    </FormField>
                  );
                })}
              </div>
              <BudgetSliders draft={draft} ceiling={ceiling} onChange={onDraft} />
              {choice !== 'custom' && parsed.valid && (
                <Button variant="outline" onClick={() => onChoose('custom')}>
                  استفاده از بازهٔ دلخواه
                </Button>
              )}
            </>
          )}
        </div>
      </div>
      <p className="text-xs leading-6 text-[var(--sf-color-muted)]">
        بازه بر اساس قیمت عادی محصول سنجیده می‌شود. هزینهٔ ارسال جداگانه محاسبه می‌شود.
      </p>
    </div>
  );
}
