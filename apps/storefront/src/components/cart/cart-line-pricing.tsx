import type { components } from '@hamidian/contracts';
import { catalogOfferConditionLabel } from '@/lib/catalog/offer-conditions';
import { formatTomanPrice } from '@/lib/catalog/presentation';

type Line = components['schemas']['BasketLinePricingDto'];
const number = new Intl.NumberFormat('fa-IR');

export function CartLinePricing({ line, estimate = false }: { line: Line; estimate?: boolean }) {
  const entries = [
    ...(line.unitBaseToman !== null
      ? [{ label: 'قیمت پایه هر واحد', amount: line.unitBaseToman }]
      : []),
    { label: 'قیمت عادی هر واحد', amount: line.unitRegularToman },
    ...(line.unitPlatingToman > 0
      ? [{ label: 'آبکاری هر واحد', amount: line.unitPlatingToman }]
      : []),
    { label: 'تخفیف کمپین این ردیف', amount: line.campaignDiscountToman },
    { label: estimate ? 'جمع برآوردی این ردیف' : 'جمع این ردیف', amount: line.lineTotalToman },
  ];
  return (
    <div className="space-y-2 text-sm">
      <dl className="space-y-1">
        {entries.map(({ label, amount }) => (
          <div className="flex flex-wrap justify-between gap-x-3" key={label}>
            <dt className="text-[var(--sf-color-muted)]">{label}</dt>
            <dd>
              <bdi>{formatTomanPrice(amount)}</bdi>
            </dd>
          </div>
        ))}
      </dl>
      {line.quotaLimitedQuantity > 0 && (
        <p className="text-xs leading-6">
          {number.format(line.quotaLimitedQuantity)} واحد مازاد سهمیه با قیمت عادی محاسبه شده است.
        </p>
      )}
      {line.conditionalOffers?.map(({ name, conditions, minimumToman }, index) => (
        <div className="text-xs leading-6" key={`${name}:${index}`}>
          <p>شرایط «{name}»</p>
          <ul className="list-disc ps-4 text-[var(--sf-color-muted)]">
            {conditions.map((condition) => (
              <li key={condition}>{catalogOfferConditionLabel(condition, minimumToman)}</li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}
