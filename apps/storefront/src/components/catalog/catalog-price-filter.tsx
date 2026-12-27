'use client';

import { useState, type CSSProperties } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/form-control';
import { normalizeCatalogFilterNumber } from '@/lib/catalog/catalog-filter-state';

const money = new Intl.NumberFormat('fa-IR', { maximumFractionDigits: 0 });

function priceDraft(text: string) {
  const digits = normalizeCatalogFilterNumber(text);
  const value = Number(digits);
  return /^\d+$/.test(digits) && Number.isSafeInteger(value) ? value : undefined;
}

export function CatalogPriceFilter({
  idPrefix,
  range,
  min,
  max,
}: {
  idPrefix: string;
  range: { min: number; max: number } | null;
  min?: number;
  max?: number;
}) {
  const [values, setValues] = useState<[string, string]>([
    min === undefined ? '' : money.format(min),
    max === undefined ? '' : money.format(max),
  ]);
  if (!range) {
    return (
      <>
        {values[0] && <input type="hidden" name="minPriceToman" value={values[0]} />}
        {values[1] && <input type="hidden" name="maxPriceToman" value={values[1]} />}
      </>
    );
  }
  const floor = range.min;
  const ceiling = range.max;
  const lower = priceDraft(values[0]) ?? floor;
  const upper = priceDraft(values[1]) ?? ceiling;
  const clamp = (value: number) => Math.min(ceiling, Math.max(floor, value));
  const positions = [clamp(Math.min(lower, upper)), clamp(Math.max(lower, upper))];
  const percent = (value: number) => ((value - floor) / (ceiling - floor)) * 100;
  const editable = floor < ceiling;
  const handlesOverlap = positions[0] === positions[1];

  function update(index: number, value: string) {
    setValues((current) => (index === 0 ? [value, current[1]] : [current[0], value]));
  }

  return (
    <div className="grid gap-3">
      {editable && (
        <div
          dir="rtl"
          className="sf-price-slider relative h-11"
          data-handles-overlap={handlesOverlap || undefined}
          style={
            {
              '--range-start': percent(positions[0]) + '%',
              '--range-end': percent(positions[1]) + '%',
            } as CSSProperties
          }
        >
          <div className="sf-price-slider-track" aria-hidden="true" />
          {['حداقل', 'حداکثر'].map((title, index) => (
            <input
              key={title}
              type="range"
              min={floor}
              max={ceiling}
              step={1}
              value={positions[index]}
              aria-label={`دستگیرهٔ ${title} قیمت`}
              aria-valuetext={money.format(positions[index]) + ' تومان'}
              onChange={(event) => {
                const next = event.currentTarget.valueAsNumber;
                update(
                  index,
                  money.format(
                    index === 0 ? Math.min(next, positions[1]) : Math.max(next, positions[0]),
                  ),
                );
              }}
            />
          ))}
        </div>
      )}
      <div className="grid grid-cols-2 gap-2">
        {(['minPriceToman', 'maxPriceToman'] as const).map((name, index) => {
          const title = index === 0 ? 'حداقل' : 'حداکثر';
          return (
            <label key={name} className="grid min-w-0 gap-1 text-xs text-[var(--sf-color-muted)]">
              {title}
              {!editable && values[index] && (
                <input type="hidden" name={name} value={values[index]} />
              )}
              <Input
                id={`${idPrefix}-${name}`}
                name={editable ? name : undefined}
                aria-label={`${title} قیمت (تومان)`}
                inputMode="numeric"
                dir="ltr"
                maxLength={20}
                disabled={!editable}
                value={values[index]}
                placeholder={money.format(index === 0 ? floor : ceiling)}
                className="px-1 text-center text-base! font-bold! tabular-nums"
                onChange={(event) => {
                  const raw = event.currentTarget.value;
                  const value = priceDraft(raw);
                  update(index, value === undefined ? raw : money.format(value));
                }}
                onBlur={() => {
                  const value = priceDraft(values[index]);
                  if (value !== undefined) update(index, money.format(clamp(value)));
                }}
              />
            </label>
          );
        })}
      </div>
      {values.some(Boolean) && (
        <Button type="button" variant="text" size="sm" onClick={() => setValues(['', ''])}>
          پاک کردن بازهٔ قیمت
        </Button>
      )}
    </div>
  );
}
