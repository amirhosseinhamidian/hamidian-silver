import { useId } from 'react';
import { formatAdminInteger } from '@/lib/presentation/formatters';
import type { MarketRateSnapshot } from './market-rates';

const timeFormatter = new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
  timeStyle: 'short',
  timeZone: 'Asia/Tehran',
});
const dateFormatter = new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
  month: 'short',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
  timeZone: 'Asia/Tehran',
});
const dayFormatter = new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
  dateStyle: 'short',
  timeZone: 'Asia/Tehran',
});
const gridLines = [0, 1 / 3, 2 / 3, 1];

export function MarketRateChart({
  rows,
  lowest,
  highest,
  label,
}: {
  rows: readonly MarketRateSnapshot[];
  lowest: number;
  highest: number;
  label: string;
}) {
  const gradient = useId();
  const chronological = [...rows].reverse();
  const start = Date.parse(chronological[0].observedAt);
  const end = Date.parse(chronological[chronological.length - 1].observedAt);
  const padding = Math.max(Math.ceil((highest - lowest) * 0.12), 2);
  const top = highest + padding;
  const bottom = Math.max(0, lowest - padding);
  const range = top - bottom;

  const points = chronological.map((row, index) => ({
    x:
      end === start
        ? (index * 600) / (rows.length - 1)
        : ((Date.parse(row.observedAt) - start) * 600) / (end - start),
    y: ((top - Number(row.amountToman)) / range) * 160,
  }));
  const line = points.map(({ x, y }) => `${x},${y}`).join(' ');
  const latest = points[points.length - 1];
  const sameDay = dayFormatter.format(start) === dayFormatter.format(end);
  const dateLabel = sameDay ? timeFormatter : dateFormatter;
  const ticks =
    start === end
      ? [start]
      : [0, 0.25, 0.5, 0.75, 1].map((position) => start + (end - start) * position);

  return (
    <figure
      role="img"
      aria-label={`نمودار نرخ ${label} به تومان از ${dateFormatter.format(start)} تا ${dateFormatter.format(end)}`}
      className="mt-4 grid grid-cols-[minmax(0,1fr)_auto] gap-x-2 gap-y-1 sm:gap-x-3"
      dir="ltr"
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 600 160"
        preserveAspectRatio="none"
        className="h-32 w-full overflow-visible sm:h-48"
      >
        <defs>
          <linearGradient id={gradient} x2="0%" y1="0%" y2="100%">
            <stop offset="0%" stopColor="var(--admin-color-primary)" stopOpacity=".18" />
            <stop offset="100%" stopColor="var(--admin-color-primary)" stopOpacity="0" />
          </linearGradient>
        </defs>
        {gridLines.map((position) => (
          <line
            key={position}
            x1="0"
            x2="600"
            y1={position * 160}
            y2={position * 160}
            stroke="var(--admin-color-border)"
            strokeDasharray="4 4"
            vectorEffect="non-scaling-stroke"
          />
        ))}
        <polygon points={`0,160 ${line} 600,160`} fill={`url(#${gradient})`} />
        <polyline
          points={line}
          fill="none"
          stroke="var(--admin-color-primary)"
          strokeWidth="2.5"
          strokeLinejoin="round"
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
        />
        <line
          x1={latest.x}
          x2={latest.x}
          y1={latest.y}
          y2={latest.y}
          stroke="var(--admin-color-surface)"
          strokeWidth="8"
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
        />
        <line
          x1={latest.x}
          x2={latest.x}
          y1={latest.y}
          y2={latest.y}
          stroke="var(--admin-color-primary)"
          strokeWidth="5"
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
      <div
        aria-hidden="true"
        className="relative text-[0.65rem] tabular-nums text-[var(--admin-color-subtle)] sm:text-xs"
      >
        {gridLines.map((position) => (
          <bdi
            key={position}
            className="absolute start-0 -translate-y-1/2 whitespace-nowrap"
            style={{ top: `${position * 100}%` }}
          >
            {formatAdminInteger(Math.round(top - position * range))}
          </bdi>
        ))}
        <bdi className="invisible">{formatAdminInteger(top)}</bdi>
      </div>
      <div
        aria-hidden="true"
        className="flex flex-wrap justify-between gap-x-2 text-[0.65rem] text-[var(--admin-color-subtle)] sm:text-xs"
      >
        {ticks.map((tick, index) => (
          <span key={tick} className={index % 2 ? 'hidden lg:inline' : undefined}>
            {dateLabel.format(tick)}
          </span>
        ))}
      </div>
    </figure>
  );
}
