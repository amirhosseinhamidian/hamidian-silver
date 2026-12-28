const persianNumber = new Intl.NumberFormat('fa-IR', {
  maximumFractionDigits: 2,
});

type DiscountBadgeProps = Readonly<{
  percent: number;
  compact?: boolean;
}>;

export function DiscountBadge({ percent, compact = false }: DiscountBadgeProps) {
  return (
    <span
      className={
        compact
          ? 'sf-catalog-price__discount-badge inline-flex items-center rounded-full bg-[var(--sf-color-surface)] px-1.5 py-0.5 text-[0.625rem] font-semibold leading-4 text-[var(--sf-color-ink)]'
          : `
        sf-catalog-price__discount-badge inline-flex min-h-6 items-center justify-center rounded-sm
        bg-[var(--sf-color-ink)] px-2 py-1 text-xs font-medium
        leading-none text-white
      `
      }
    >
      {persianNumber.format(percent)}٪
    </span>
  );
}
