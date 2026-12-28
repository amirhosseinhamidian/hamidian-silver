export function CampaignTag({ name, compact = false }: { name: string; compact?: boolean }) {
  if (compact) {
    return (
      <span
        title={name}
        className="sf-catalog-price__campaign-tag inline-block max-w-full truncate rounded-sm px-1.5 align-middle text-[0.6875rem] leading-4 text-[var(--sf-color-muted)]"
      >
        {name}
      </span>
    );
  }
  return (
    <span className="sf-catalog-price__campaign-tag inline-block max-w-full rounded-sm bg-[var(--sf-color-ink)] px-2 py-0.5 text-xs font-medium leading-5 text-[var(--sf-color-inverse)] [overflow-wrap:anywhere]">
      {name}
    </span>
  );
}
