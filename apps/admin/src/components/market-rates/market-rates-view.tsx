'use client';

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { AdminIcon, type AdminIconName } from '@/components/layout/admin-icon';
import { Button } from '@/components/ui/button';
import { Dialog, DialogClose, DialogContent, DialogTrigger } from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/form-control';
import { FormField } from '@/components/ui/form-field';
import { MoneyInput } from '@/components/ui/money-input';
import { Select } from '@/components/ui/select';
import { requestFinanceResource, FinanceRequestError } from '@/lib/finance/resource-client';
import {
  formatAdminDateTime,
  formatAdminInteger,
  formatAdminToman,
  parseAdminWholeToman,
} from '@/lib/presentation/formatters';
import { cn } from '@/lib/ui/cn';
import { MarketRateChart } from './market-rate-chart';
import {
  marketRateEndpoint,
  marketRateLabels,
  marketRateUnits,
  RateSource,
  useMarketRates,
  type MarketRate,
  type MarketRateSnapshot,
} from './market-rates';

type Symbol = MarketRate['symbol'];
const featured = [
  { symbol: 'SILVER_925', icon: 'layers', tone: 'bg-slate-100 text-slate-600' },
  { symbol: 'GOLD_18', icon: 'gem', tone: 'bg-amber-100 text-amber-800' },
  { symbol: 'USD', icon: 'dollar', tone: 'bg-blue-50 text-blue-700' },
] as const;
const metals: Symbol[] = ['SILVER_999', 'SILVER_990', 'SILVER_925', 'GOLD_24'];
const coins: Symbol[] = ['COIN_EMAMI', 'COIN_BAHAR', 'COIN_HALF', 'COIN_QUARTER'];
const choices = [...new Set([...featured.map(({ symbol }) => symbol), ...metals, ...coins])].map(
  (value) => ({ value, label: marketRateLabels[value] }),
);
const panel =
  'min-w-0 rounded-xl border border-[var(--admin-color-border)] bg-[var(--admin-color-surface)]';
const muted = 'text-[var(--admin-color-subtle)]';
const focus =
  'outline-none focus-visible:ring-2 focus-visible:ring-[var(--admin-color-primary)] focus-visible:ring-offset-2';
const statusLabel = {
  FRESH: 'تازه',
  STALE: 'نیازمند به‌روزرسانی',
  MANUAL: 'نرخ دستی',
  UNAVAILABLE: 'نامشخص',
};
const percentFormat = new Intl.NumberFormat('fa-IR', {
  style: 'percent',
  signDisplay: 'exceptZero',
  maximumFractionDigits: 2,
});
const signedInteger = new Intl.NumberFormat('fa-IR', { signDisplay: 'exceptZero' });
const historyBatch = 5;

function SectionTitle({ icon, children }: { icon: AdminIconName; children: ReactNode }) {
  return (
    <h2 className="flex items-center gap-2 text-base font-bold sm:text-lg">
      <AdminIcon name={icon} className={cn('size-5 shrink-0', muted)} />
      {children}
    </h2>
  );
}

function RateGroup({
  title,
  icon,
  unit,
  symbols,
  rates,
  selected,
  onSelect,
}: {
  title: string;
  icon: AdminIconName;
  unit: string;
  symbols: readonly Symbol[];
  rates: ReadonlyMap<Symbol, MarketRate>;
  selected: Symbol;
  onSelect: (symbol: Symbol) => void;
}) {
  return (
    <section className={cn(panel, 'px-4 py-4 sm:px-5')}>
      <header className="flex flex-wrap items-center justify-between gap-2 pb-2">
        <SectionTitle icon={icon}>{title}</SectionTitle>
        <span className={cn('text-xs', muted)}>{unit}</span>
      </header>
      <ul className="divide-y divide-[var(--admin-color-border)]">
        {symbols.map((symbol) => {
          const snapshot = rates.get(symbol)?.snapshot;
          return (
            <li key={symbol}>
              <button
                type="button"
                aria-pressed={selected === symbol}
                className={cn(
                  'flex w-full flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5 rounded-sm py-3 text-start text-sm font-semibold hover:bg-[var(--admin-color-surface-hover)]',
                  selected === symbol && 'text-[var(--admin-color-primary)]',
                  focus,
                )}
                onClick={() => onSelect(symbol)}
              >
                <span>{marketRateLabels[symbol]}</span>
                <span className="tabular-nums">
                  {snapshot ? (
                    <>
                      <bdi>{formatAdminInteger(Number(snapshot.amountToman))}</bdi>{' '}
                      <span className={cn('text-xs font-medium', muted)}>تومان</span>
                    </>
                  ) : (
                    <span className={cn('text-xs font-medium', muted)}>نامشخص</span>
                  )}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export function MarketRatesView({ canApprove }: { canApprove: boolean }) {
  const { rates, error, refresh } = useMarketRates();
  const [symbol, setSymbol] = useState<Symbol>('SILVER_925');
  const [history, setHistory] = useState<{ symbol: Symbol; rows: MarketRateSnapshot[] | null }>();
  const [visibleRows, setVisibleRows] = useState(historyBatch);
  const [version, setVersion] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const [manualOpen, setManualOpen] = useState(false);
  const [manualSymbol, setManualSymbol] = useState<Symbol>('SILVER_925');
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState('');
  const [success, setSuccess] = useState('');
  const previous = useRef<{ payload: string; id: string } | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    void requestFinanceResource<MarketRateSnapshot[]>(
      marketRateEndpoint + '/history?' + new URLSearchParams({ symbol }),
      { signal: controller.signal },
    )
      .then((rows) => {
        if (!controller.signal.aborted) setHistory({ symbol, rows });
      })
      .catch(() => {
        if (!controller.signal.aborted) setHistory({ symbol, rows: null });
      });
    return () => controller.abort();
  }, [symbol, version]);

  function selectAsset(value: Symbol) {
    if (symbol === value) return;
    setHistory(undefined);
    setVisibleRows(historyBatch);
    setSymbol(value);
  }

  async function reload() {
    setRefreshing(true);
    setHistory(undefined);
    setVersion((count) => count + 1);
    try {
      await refresh();
    } finally {
      setRefreshing(false);
    }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    setFailure('');
    setSuccess('');
    const value = parseAdminWholeToman(amount);
    if (!value || value >= 10 ** 15 || reason.trim().length < 3) {
      setFailure('مبلغ صحیح و مثبت به تومان و دلیل ثبت را وارد کنید.');
      return;
    }
    const data = { symbol: manualSymbol, amountToman: String(value), reason: reason.trim() };
    const payload = JSON.stringify(data);
    if (previous.current?.payload !== payload)
      previous.current = { payload, id: crypto.randomUUID() };

    setSaving(true);
    try {
      await requestFinanceResource(marketRateEndpoint + '/manual', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...data, id: previous.current.id }),
      });
      previous.current = null;
      setAmount('');
      setReason('');
      setManualOpen(false);
      setSuccess('نرخ دستی در سابقه ثبت شد. هنگام نبود نرخ تازهٔ خودکار نمایش داده می‌شود.');
      selectAsset(manualSymbol);
      await reload();
    } catch (caught) {
      if (caught instanceof FinanceRequestError && caught.status === 409) previous.current = null;
      setFailure(caught instanceof Error ? caught.message : 'ثبت نرخ دستی ممکن نشد.');
    } finally {
      setSaving(false);
    }
  }

  const bySymbol = new Map(rates?.map((rate) => [rate.symbol, rate]));
  const selectedRate = bySymbol.get(symbol);
  const currentHistory = history?.symbol === symbol ? history : undefined;
  const rows = currentHistory?.rows;
  const label = marketRateLabels[symbol];
  const amounts = rows?.map(({ amountToman }) => Number(amountToman)) ?? [];
  const lowest = amounts.length ? Math.min(...amounts) : null;
  const highest = amounts.length ? Math.max(...amounts) : null;
  const oldest = amounts.at(-1);
  const change = amounts.length > 1 && oldest ? (amounts[0] - oldest) / oldest : null;
  const canShowChart = rows && rows.length > 1 && lowest !== null && highest !== null;
  const shown = rows?.slice(0, visibleRows) ?? [];

  return (
    <div className="space-y-4 sm:space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 pb-1">
        <div>
          <h1 className="text-2xl font-black sm:text-3xl">نرخ بازار</h1>
          <p className={cn('mt-1 text-sm', muted)}>آخرین قیمت ارز، طلا و نقره · مبالغ به تومان</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            loading={refreshing}
            leadingIcon={<AdminIcon name="refresh" className="size-4" />}
            onClick={() => void reload()}
          >
            به‌روزرسانی
          </Button>
          {canApprove && (
            <Dialog
              open={manualOpen}
              onOpenChange={(open) => {
                if (saving) return;
                if (open) {
                  setManualSymbol(symbol);
                  setAmount('');
                  setReason('');
                  setFailure('');
                }
                setManualOpen(open);
              }}
            >
              <DialogTrigger asChild>
                <Button leadingIcon={<AdminIcon name="plus" className="size-5" />}>
                  ثبت نرخ دستی
                </Button>
              </DialogTrigger>
              <DialogContent
                size="sm"
                hideClose
                title="ثبت نرخ دستی"
                className="[&>header]:border-0 [&>header]:ps-5 [&>header]:pe-16"
              >
                <DialogClose asChild>
                  <Button
                    variant="outline"
                    aria-label="بستن"
                    className="absolute end-5 top-3.5 size-9 min-h-0 p-0"
                    disabled={saving}
                  >
                    <AdminIcon name="close" className="size-4" />
                  </Button>
                </DialogClose>
                <form onSubmit={save} className="space-y-4">
                  <FormField id="manual-rate-symbol" label="دارایی" required>
                    {(control) => (
                      <Select
                        {...control}
                        value={manualSymbol}
                        onValueChange={(value) => setManualSymbol(value as Symbol)}
                        options={choices}
                        disabled={saving}
                      />
                    )}
                  </FormField>
                  <FormField id="manual-rate-amount" label="نرخ هر واحد (تومان)" required>
                    {(control) => (
                      <MoneyInput
                        {...control}
                        value={amount}
                        onChange={(event) => setAmount(event.currentTarget.value)}
                        placeholder="مبلغ را وارد کنید"
                        wholeToman
                        required
                        disabled={saving}
                      />
                    )}
                  </FormField>
                  <FormField id="manual-rate-reason" label="دلیل و مرجع نرخ" required>
                    {(control) => (
                      <Textarea
                        {...control}
                        value={reason}
                        onChange={(event) => setReason(event.currentTarget.value)}
                        placeholder="دلیل ثبت نرخ و مرجع آن"
                        required
                        minLength={3}
                        maxLength={500}
                        disabled={saving}
                      />
                    )}
                  </FormField>
                  {failure && (
                    <p role="alert" className="text-sm text-[var(--admin-color-danger)]">
                      {failure}
                    </p>
                  )}
                  <Button className="w-full" type="submit" loading={saving}>
                    {saving ? 'در حال ثبت…' : 'ثبت نرخ دستی'}
                  </Button>
                  <p className={cn('text-xs leading-5', muted)}>
                    نرخ دستی در سابقه ثبت می‌شود و هنگام نبود نرخ تازهٔ خودکار نمایش داده می‌شود.
                  </p>
                </form>
              </DialogContent>
            </Dialog>
          )}
        </div>
      </header>

      {success && (
        <p
          role="status"
          className="rounded-lg bg-[var(--admin-color-success-soft)] p-3 text-sm text-[var(--admin-color-success)]"
        >
          {success}
        </p>
      )}
      {error ? (
        <p role="alert" className={cn(panel, 'p-3 text-sm')}>
          ارتباط با نرخ بازار برقرار نشد. {rates && 'آخرین نرخ‌های دریافتی نمایش داده می‌شوند.'}
        </p>
      ) : (
        !rates && (
          <p role="status" className={cn(panel, 'p-3 text-sm')}>
            در حال دریافت نرخ بازار…
          </p>
        )
      )}

      <ul aria-label="نرخ‌های اصلی بازار به تومان" className="grid gap-3 md:grid-cols-3">
        {featured.map(({ symbol: asset, icon, tone }) => {
          const rate = bySymbol.get(asset);
          const active = symbol === asset;
          const snapshot = rate?.snapshot;
          const status = !snapshot ? 'UNAVAILABLE' : error ? 'STALE' : rate.status;
          return (
            <li
              key={asset}
              className={cn(
                panel,
                'relative grid gap-2.5 overflow-hidden p-4 sm:gap-3 sm:p-5',
                active &&
                  'border-[var(--admin-color-primary)] bg-linear-to-br from-[#142949] to-[#1b3b6b] text-white',
              )}
            >
              <button
                type="button"
                aria-pressed={active}
                className="flex w-full items-center justify-between gap-2 rounded-sm text-start text-sm font-bold outline-none after:absolute after:inset-0 focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-[var(--admin-color-primary)] sm:text-base"
                onClick={() => selectAsset(asset)}
              >
                <span>{marketRateLabels[asset]}</span>
                <span
                  className={cn(
                    'grid size-10 shrink-0 place-items-center rounded-xl sm:size-11',
                    tone,
                  )}
                >
                  <AdminIcon name={icon} className="size-5 sm:size-6" />
                </span>
              </button>
              <p className="min-w-0 text-xl font-black tabular-nums sm:text-2xl xl:text-3xl">
                {snapshot ? (
                  <bdi className="break-all">
                    {formatAdminInteger(Number(snapshot.amountToman))}
                  </bdi>
                ) : (
                  '—'
                )}
              </p>
              <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-xs">
                <span className={active ? 'text-slate-200' : muted}>
                  {asset === 'USD' ? 'تومان / هر دلار' : 'تومان / هر گرم'}
                </span>
                <span
                  className={cn(
                    'inline-flex items-center gap-1',
                    status === 'STALE'
                      ? active
                        ? 'text-amber-300'
                        : 'text-[var(--admin-color-warning)]'
                      : status === 'FRESH'
                        ? active
                          ? 'text-emerald-300'
                          : 'text-[var(--admin-color-success)]'
                        : active
                          ? 'text-slate-200'
                          : muted,
                  )}
                >
                  <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />
                  {rates || error ? statusLabel[status] : 'در حال دریافت'}
                </span>
              </div>
              <div className={cn('text-xs font-medium', active ? 'text-slate-200' : muted)}>
                {snapshot ? (
                  <RateSource
                    source={snapshot.source}
                    className="relative z-10 underline-offset-2 hover:underline"
                  />
                ) : (
                  '—'
                )}
              </div>
            </li>
          );
        })}
      </ul>

      <div className="grid gap-3 sm:grid-cols-2 sm:gap-4">
        <RateGroup
          title="فلزات گران‌بها"
          icon="layers"
          unit="هر گرم"
          symbols={metals}
          rates={bySymbol}
          selected={symbol}
          onSelect={selectAsset}
        />
        <RateGroup
          title="بازار سکه"
          icon="coins"
          unit="هر عدد"
          symbols={coins}
          rates={bySymbol}
          selected={symbol}
          onSelect={selectAsset}
        />
      </div>

      <section className={cn(panel, 'p-4 sm:p-5')}>
        <header className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <SectionTitle icon="chart">روند تغییرات نرخ</SectionTitle>
          <div className="w-40 max-w-full">
            <Select
              aria-label="دارایی نمودار"
              value={symbol}
              options={choices}
              onValueChange={(value) => selectAsset(value as Symbol)}
            />
          </div>
        </header>
        <dl className="flex flex-wrap items-center gap-3 sm:gap-x-5">
          <div>
            <dt className={cn('text-xs', muted)}>
              {label}
              {selectedRate && ` · ${marketRateUnits[selectedRate.unit]}`}
            </dt>
            <dd className="text-xl font-black tabular-nums [overflow-wrap:anywhere] sm:text-3xl">
              {selectedRate?.snapshot
                ? formatAdminToman(Number(selectedRate.snapshot.amountToman))
                : 'نرخ نامشخص'}
            </dd>
          </div>
          {change !== null && (
            <div
              className={cn(
                'rounded-md px-2 py-1 text-xs font-semibold',
                change < 0
                  ? 'bg-[var(--admin-color-danger-soft)] text-[var(--admin-color-danger)]'
                  : 'bg-[var(--admin-color-success-soft)] text-[var(--admin-color-success)]',
              )}
            >
              <dt className="sr-only">تغییر در بازهٔ نمودار</dt>
              <dd>
                <bdi>{percentFormat.format(change)}</bdi> در بازه
              </dd>
            </div>
          )}
          {highest !== null && lowest !== null && (
            <>
              <div className="border-s border-[var(--admin-color-border)] ps-3">
                <dt className={cn('text-xs', muted)}>بیشترین نرخ ثبت‌شده</dt>
                <dd className="font-bold tabular-nums">{formatAdminInteger(highest)}</dd>
              </div>
              <div className="border-s border-[var(--admin-color-border)] ps-3">
                <dt className={cn('text-xs', muted)}>کمترین نرخ ثبت‌شده</dt>
                <dd className="font-bold tabular-nums">{formatAdminInteger(lowest)}</dd>
              </div>
            </>
          )}
        </dl>
        {canShowChart ? (
          <MarketRateChart rows={rows} lowest={lowest} highest={highest} label={label} />
        ) : (
          <div
            className={cn(
              'mt-4 grid min-h-28 place-items-center rounded-lg bg-[var(--admin-color-surface-subtle)] p-3 text-center text-sm',
              muted,
            )}
          >
            {!currentHistory ? (
              <p role="status">در حال خواندن سابقه…</p>
            ) : rows === null ? (
              <div role="alert" className="flex flex-wrap items-center justify-center gap-2">
                <p>دریافت سابقه ممکن نشد.</p>
                <Button variant="outline" size="sm" onClick={() => void reload()}>
                  تلاش دوباره
                </Button>
              </div>
            ) : (
              <p>
                {amounts.length
                  ? 'برای رسم روند دست‌کم دو نرخ ثبت‌شده لازم است.'
                  : 'هنوز نرخی برای این دارایی ثبت نشده است.'}
              </p>
            )}
          </div>
        )}
      </section>

      <section className={cn(panel, 'p-4 sm:p-5')}>
        <header className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <SectionTitle icon="clock">سابقه نرخ</SectionTitle>
          <span className={cn('text-xs', muted)}>{label}</span>
        </header>
        {shown.length ? (
          <>
            <table className="w-full table-fixed border-collapse text-start text-xs sm:text-sm">
              <caption className="sr-only">نرخ‌های ثبت‌شدهٔ {label} به تومان</caption>
              <thead className="bg-[var(--admin-color-surface-subtle)] text-[var(--admin-color-muted)]">
                <tr>
                  <th scope="col" className="w-[29%] px-1 py-2.5 text-start sm:px-3">
                    زمان نرخ
                  </th>
                  <th scope="col" className="w-[28%] px-1 py-2.5 text-start sm:px-3">
                    نرخ (تومان)
                  </th>
                  <th scope="col" className="w-1/5 px-1 py-2.5 text-start sm:w-[17%] sm:px-3">
                    تغییر
                  </th>
                  <th scope="col" className="px-1 py-2.5 text-start sm:px-3">
                    منبع
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--admin-color-border)] border-b border-[var(--admin-color-border)]">
                {shown.map((row, index) => {
                  const prior = amounts[index + 1];
                  const delta = prior === undefined ? null : amounts[index] - prior;
                  return (
                    <tr key={row.id}>
                      <td className="px-1 py-3 sm:px-3">
                        <time dateTime={row.observedAt}>{formatAdminDateTime(row.observedAt)}</time>
                      </td>
                      <td className="px-1 py-3 font-bold tabular-nums sm:px-3">
                        <bdi className="break-all">{formatAdminInteger(amounts[index])}</bdi>
                      </td>
                      <td
                        className={cn(
                          'px-1 py-3 text-[0.6875rem] tabular-nums sm:px-3 sm:text-sm',
                          delta === null || delta === 0
                            ? muted
                            : delta > 0
                              ? 'text-[var(--admin-color-success)]'
                              : 'text-[var(--admin-color-danger)]',
                        )}
                      >
                        <bdi className="break-all">
                          {delta === null ? '—' : signedInteger.format(delta)}
                        </bdi>
                      </td>
                      <td className="px-1 py-3 sm:px-3">
                        <span
                          className={cn(
                            'inline-block rounded-md bg-[var(--admin-color-surface-hover)] px-1.5 py-1 [overflow-wrap:anywhere]',
                            muted,
                          )}
                        >
                          <RateSource source={row.source} />
                        </span>
                        {row.reason && (
                          <p className={cn('mt-1 break-words text-xs', muted)}>{row.reason}</p>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <footer className="mt-3 flex flex-wrap items-center justify-between gap-2">
              <p className={cn('text-xs', muted)}>
                {formatAdminInteger(shown.length)} رکورد از {formatAdminInteger(amounts.length)}{' '}
                رکورد
              </p>
              {shown.length < amounts.length && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setVisibleRows((count) => count + historyBatch)}
                >
                  مشاهده بیشتر
                </Button>
              )}
            </footer>
          </>
        ) : (
          <p className={cn('text-sm', muted)}>
            {!currentHistory
              ? 'در حال بارگذاری سابقه…'
              : rows === null
                ? 'سابقه در دسترس نیست.'
                : 'سابقه‌ای برای نمایش وجود ندارد.'}
          </p>
        )}
      </section>
    </div>
  );
}
