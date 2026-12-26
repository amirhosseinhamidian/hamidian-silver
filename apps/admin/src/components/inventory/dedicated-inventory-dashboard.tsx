'use client';

import type { components } from '@hamidian/contracts';
import { useEffect, useId, useState, type FormEvent } from 'react';
import { FinanceBars, FinanceRangeFields } from '@/components/finance/finance-report-controls';
import { RateSource } from '@/components/market-rates/market-rates';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/form-control';
import { FormField } from '@/components/ui/form-field';
import { ResponsiveDataView } from '@/components/ui/responsive-data-view';
import { Select } from '@/components/ui/select';
import {
  dashboardPresets,
  dashboardRange,
  type DashboardPreset,
} from '@/lib/finance/dashboard-period';
import { validRange, type DateRange } from '@/lib/finance/report-period';
import type { AdminWarehouse } from '@/lib/inventory/inventory-model';
import { orderChannelLabels } from '@/lib/orders/orders-model';
import { formatAdminDateTime, toAsciiDigits } from '@/lib/presentation/formatters';
import {
  dedicatedStockChangeChannel,
  formatStockAmount,
  requestDedicated,
  useDedicatedData,
} from './dedicated-inventory-data';
import { DedicatedInventoryView } from './dedicated-inventory-view';
import { operationLabels, StockPages } from './dedicated-stock-details';

type Schemas = components['schemas'];
type Summary = Schemas['DedicatedStockSummaryDto'];
type Tab = 'stock' | 'activity' | 'performance';
type Warehouses = readonly AdminWarehouse[] | null;

const tabs = [
  { id: 'stock', label: 'موجودی فعلی' },
  { id: 'activity', label: 'گردش موجودی' },
  { id: 'performance', label: 'عملکرد فروش' },
] as const;
const grams = (value: string | null) => formatStockAmount(value, 'گرم');
const money = (value: string | null) => formatStockAmount(value, 'تومان');
const moneyBigInt = (value: bigint) => money(value.toString());
const anyWarehouse = { value: 'all', label: 'همهٔ انبارها' };
const anyChannel = { value: 'all', label: 'همهٔ کانال‌ها' };

export function DedicatedInventoryDashboard({
  warehouses,
  categories,
  canWrite,
  canEditCatalog,
  canReadPerformance,
}: {
  warehouses: Warehouses;
  categories: readonly { value: string; label: string }[];
  canWrite: boolean;
  canEditCatalog: boolean;
  canReadPerformance: boolean;
}) {
  const [tab, setTab] = useState<Tab>('stock');
  return (
    <div className="space-y-4">
      <nav aria-label="نماهای موجودی اختصاصی" className="flex flex-wrap gap-2">
        {tabs
          .filter(({ id }) => id !== 'performance' || canReadPerformance)
          .map(({ id, label }) => (
            <Button
              key={id}
              type="button"
              variant={tab === id ? 'primary' : 'outline'}
              aria-pressed={tab === id}
              onClick={() => setTab(id)}
            >
              {label}
            </Button>
          ))}
      </nav>
      {tab === 'stock' && (
        <>
          <CurrentStock canWrite={canWrite} />
          <DedicatedInventoryView
            warehouses={warehouses}
            categories={categories}
            canWrite={canWrite}
            canEditCatalog={canEditCatalog}
          />
        </>
      )}
      {tab === 'activity' && <StockActivity warehouses={warehouses} />}
      {tab === 'performance' && <StockPerformance />}
    </div>
  );
}

function CurrentStock({ canWrite }: { canWrite: boolean }) {
  const [revision, setRevision] = useState(0);
  const refresh = () => setRevision((value) => value + 1);
  const summary = useDedicatedData<Summary>('/summary', revision);
  useEffect(() => {
    const channel = new BroadcastChannel(dedicatedStockChangeChannel);
    const changed = () => setRevision((value) => value + 1);
    channel.addEventListener('message', changed);
    window.addEventListener('focus', changed);
    return () => {
      channel.close();
      window.removeEventListener('focus', changed);
    };
  }, []);
  if (summary === undefined) return <p role="status">در حال دریافت ماندهٔ موجودی…</p>;
  if (summary === null) return <LoadError onRetry={refresh} />;

  const metrics = [
    ['تعداد فیزیکی', formatStockAmount(summary.quantity)],
    ['تعداد رزرو', formatStockAmount(summary.reservedQuantity)],
    ['تعداد نگهداری', formatStockAmount(summary.heldQuantity)],
    ['تعداد قابل عرضه', formatStockAmount(summary.sellableQuantity)],
    ['وزن فیزیکی', grams(summary.weightGrams)],
    ['وزن قابل عرضه', grams(summary.sellableWeightGrams)],
    ['بهای خرید موجودی فعلی', money(summary.purchaseCostToman)],
    ['ارزش روز تخمینی زیورآلات نقره', money(summary.marketValueToman)],
  ];
  return (
    <Card
      title="ماندهٔ کل انبارها"
      description="وزن و تعداد قابل عرضه پس از کسر رزرو و با توجه به وضعیت عرضه محاسبه می‌شوند."
    >
      <dl className="grid grid-cols-2 gap-2 xl:grid-cols-4">
        {metrics.map(([label, amount]) => (
          <div
            className="min-w-0 rounded-lg bg-[var(--admin-color-surface-subtle)] p-3"
            key={label}
          >
            <dt className="text-sm">{label}</dt>
            <dd className="mt-1 break-words text-base font-bold">{amount}</dd>
          </div>
        ))}
      </dl>
      {summary.marketRates.length > 0 && (
        <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-[var(--admin-color-muted)]">
          {summary.marketRates.map(({ symbol, snapshot, status }) => (
            <li key={symbol}>
              عیار {formatStockAmount(symbol.split('_')[1])}{' '}
              {snapshot ? (
                <>
                  · <RateSource source={snapshot.source} /> ·{' '}
                  {formatAdminDateTime(snapshot.observedAt)}
                </>
              ) : (
                '· نرخ در دسترس نیست'
              )}
              {status === 'STALE' && ' · نرخ قدیمی'}
            </li>
          ))}
        </ul>
      )}
      {summary.marketValueToman === null && (
        <p className="mt-2 text-sm text-[var(--admin-color-muted)]">
          برآورد به عیار ثبت‌شده و نرخ معتبر برای تمام زیورآلات نیاز دارد.
        </p>
      )}
      <StockGoal
        key={summary.goal.version}
        summary={summary}
        canWrite={canWrite}
        onSave={refresh}
      />
    </Card>
  );
}

function milli(gramsValue: string) {
  const [whole, fraction = ''] = gramsValue.split('.');
  return BigInt(whole + fraction.padEnd(3, '0'));
}

function StockGoal({
  summary,
  canWrite,
  onSave,
}: {
  summary: Summary;
  canWrite: boolean;
  onSave: () => void;
}) {
  const id = useId();
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const target = summary.goal.grams;
  const percentTenths = target
    ? (milli(summary.goalWeightGrams) * BigInt(1000)) / milli(target)
    : null;

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const raw = toAsciiDigits(String(new FormData(event.currentTarget).get('grams') ?? ''))
      .replaceAll('٫', '.')
      .trim();
    if (raw && !/^(?!0(?:\.0{1,3})?$)(?:0|[1-9]\d{0,11})(?:\.\d{1,3})?$/.test(raw)) {
      setError('وزن هدف باید مثبت و حداکثر تا سه رقم اعشار باشد.');
      return;
    }
    setError('');
    setSaving(true);
    try {
      await requestDedicated('/goal', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ grams: raw || null, expectedVersion: summary.goal.version }),
      });
      setEditing(false);
      onSave();
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'ذخیرهٔ هدف وزنی ممکن نشد.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <section
      className="mt-4 space-y-3 border-t border-[var(--admin-color-border)] pt-4"
      aria-labelledby={id}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-bold" id={id}>
          هدف وزنی زیورآلات
        </h2>
        {canWrite && !editing && (
          <Button type="button" variant="outline" size="sm" onClick={() => setEditing(true)}>
            تغییر هدف
          </Button>
        )}
      </div>
      <p className="text-sm">
        {grams(summary.goalWeightGrams)} وزن واقعی زیورآلات
        {target ? ' از ' + grams(target) : ' · هدف تنظیم نشده است'}
      </p>
      {percentTenths !== null && (
        <>
          <p className="text-sm">
            {formatStockAmount(
              String(percentTenths / BigInt(10)) + '.' + String(percentTenths % BigInt(10)),
            )}{' '}
            درصد
          </p>
          <progress
            aria-labelledby={id}
            className="block h-2 w-full appearance-none overflow-hidden rounded-full bg-[var(--admin-color-border)] [&::-webkit-progress-bar]:bg-[var(--admin-color-border)] [&::-webkit-progress-value]:bg-[var(--admin-color-primary)] [&::-moz-progress-bar]:bg-[var(--admin-color-primary)]"
            max={1000}
            value={Number(percentTenths > BigInt(1000) ? BigInt(1000) : percentTenths)}
          />
        </>
      )}
      {editing && (
        <form onSubmit={save} className="space-y-2">
          <div className="flex flex-wrap items-end gap-2">
            <FormField
              id={id + '-grams'}
              label="هدف وزنی (گرم)"
              hint="برای حذف هدف، مقدار را خالی بگذارید."
            >
              {(control) => (
                <Input
                  {...control}
                  name="grams"
                  inputMode="decimal"
                  maxLength={16}
                  defaultValue={target ?? ''}
                  disabled={saving}
                />
              )}
            </FormField>
          </div>
          {error && <Alert tone="danger">{error}</Alert>}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={saving}>
              {saving ? 'در حال ذخیره…' : 'ذخیرهٔ هدف'}
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={saving}
              onClick={() => {
                setEditing(false);
                setError('');
              }}
            >
              انصراف
            </Button>
          </div>
        </form>
      )}
    </section>
  );
}

function LoadError({ onRetry }: { onRetry: () => void }) {
  return (
    <Alert tone="danger">
      <p>خواندن اطلاعات موجودی ممکن نشد.</p>
      <Button className="mt-2" size="sm" variant="outline" type="button" onClick={onRetry}>
        تلاش دوباره
      </Button>
    </Alert>
  );
}

function StockDateFilter({
  value,
  onChange,
}: {
  value: DateRange;
  onChange: (range: DateRange) => void;
}) {
  const id = useId();
  const [preset, setPreset] = useState<DashboardPreset>('monthly');
  return (
    <div className="grid items-start gap-3 lg:grid-cols-[minmax(12rem,1fr)_minmax(0,3fr)]">
      <FormField id={id} label="دوره">
        {(control) => (
          <Select
            {...control}
            value={preset}
            onValueChange={(selected) => {
              const next = selected as DashboardPreset;
              setPreset(next);
              if (next !== 'custom') onChange(dashboardRange(next, 0));
            }}
            options={dashboardPresets
              .filter(([value]) => value !== 'year')
              .map(([value, label]) => ({ value, label }))}
          />
        )}
      </FormField>
      <FinanceRangeFields
        label="بازهٔ گزارش"
        value={value}
        onChange={(range) => {
          setPreset('custom');
          onChange(range);
        }}
      />
    </div>
  );
}

function StockActivity({ warehouses }: { warehouses: Warehouses }) {
  const id = useId();
  const [period, setPeriod] = useState(() => dashboardRange('monthly', 0));
  const [warehouse, setWarehouse] = useState('all');
  const [operation, setOperation] = useState('all');
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const valid = validRange(period);
  const params = new URLSearchParams({
    ...period,
    ...(warehouse === 'all' ? {} : { warehouseId: warehouse }),
    ...(operation === 'all' ? {} : { operation }),
    page: String(page),
  });
  const result = useDedicatedData<Schemas['DedicatedStockActivityPageDto']>(
    valid ? '/activity?' + params : null,
    revision,
  );
  return (
    <Card title="گردش‌های ثبت‌شده">
      <div className="space-y-4">
        <StockDateFilter
          value={period}
          onChange={(range) => {
            setPeriod(range);
            setPage(1);
          }}
        />
        <div className="grid gap-3 sm:grid-cols-2">
          <FormField id={id + '-warehouse'} label="انبار">
            {(control) => (
              <Select
                {...control}
                value={warehouse}
                onValueChange={(value) => {
                  setWarehouse(value);
                  setPage(1);
                }}
                options={[
                  anyWarehouse,
                  ...(warehouses ?? []).map(({ id, name }) => ({ value: id, label: name })),
                ]}
              />
            )}
          </FormField>
          <FormField id={id + '-operation'} label="نوع گردش">
            {(control) => (
              <Select
                {...control}
                value={operation}
                onValueChange={(value) => {
                  setOperation(value);
                  setPage(1);
                }}
                options={[
                  { value: 'all', label: 'همهٔ گردش‌ها' },
                  ...Object.entries(operationLabels).map(([value, label]) => ({ value, label })),
                ]}
              />
            )}
          </FormField>
        </div>
        {!valid ? (
          <Alert tone="warning">بازهٔ معتبر با حداکثر ۳۶۷ روز وارد کنید.</Alert>
        ) : result === null ? (
          <LoadError onRetry={() => setRevision((value) => value + 1)} />
        ) : (
          <>
            <ResponsiveDataView
              rows={result?.rows ?? []}
              getRowKey={({ id }) => id}
              loading={result === undefined}
              caption="گردش موجودی اختصاصی"
              mobileLabel="گردش‌های موجودی"
              compact
              emptyTitle="برای این فیلتر گردشی ثبت نشده است."
              columns={[
                {
                  id: 'date',
                  header: 'زمان ثبت',
                  cell: ({ recordedAt }) => formatAdminDateTime(recordedAt),
                },
                {
                  id: 'product',
                  header: 'محصول',
                  cell: ({ productName, sku }) => (
                    <>
                      {productName} <bdi>{sku}</bdi>
                    </>
                  ),
                },
                {
                  id: 'event',
                  header: 'گردش',
                  cell: ({ operation, reason }) => (
                    <>
                      {operationLabels[operation]}
                      {reason && <p className="max-w-60 break-words text-xs">{reason}</p>}
                    </>
                  ),
                },
                { id: 'warehouse', header: 'انبار', cell: ({ warehouseName }) => warehouseName },
                {
                  id: 'quantity',
                  header: 'مانده / رزرو',
                  cell: ({ before, after }) => (
                    <>
                      {formatStockAmount(after.quantity)} / {formatStockAmount(after.reserved)}
                      {before && (
                        <p className="text-xs">
                          قبلی {formatStockAmount(before.quantity)} /{' '}
                          {formatStockAmount(before.reserved)}
                        </p>
                      )}
                    </>
                  ),
                },
                {
                  id: 'weight',
                  header: 'وزن پس از گردش',
                  cell: ({ after }) => grams(after.weightGrams),
                },
              ]}
              renderMobileCard={(row) => (
                <article className="space-y-1 rounded-lg border border-[var(--admin-color-border)] p-3 text-sm">
                  <h3 className="font-bold">
                    {row.productName} · {operationLabels[row.operation]}
                  </h3>
                  <p>
                    {row.warehouseName} · {formatAdminDateTime(row.recordedAt)}
                  </p>
                  <p>
                    مانده {formatStockAmount(row.after.quantity)} · رزرو{' '}
                    {formatStockAmount(row.after.reserved)} · {grams(row.after.weightGrams)}
                  </p>
                  {row.reason && <p className="break-words">{row.reason}</p>}
                </article>
              )}
            />
            {result && (page > 1 || result.total > result.limit) && (
              <StockPages
                page={page}
                limit={result.limit}
                total={result.total}
                onChange={setPage}
              />
            )}
          </>
        )}
      </div>
    </Card>
  );
}

function StockPerformance() {
  const id = useId();
  const [period, setPeriod] = useState(() => dashboardRange('monthly', 0));
  const [channel, setChannel] = useState('all');
  const [revision, setRevision] = useState(0);
  const valid = validRange(period);
  const params = new URLSearchParams({ ...period, ...(channel === 'all' ? {} : { channel }) });
  const report = useDedicatedData<Schemas['DedicatedStockPerformanceDto']>(
    valid ? '/performance?' + params : null,
    revision,
  );
  return (
    <Card
      title="عملکرد فروش موجودی اختصاصی"
      description="تعداد و وزن بر اساس تحویل و مرجوعی بر اساس دریافت ثبت‌شده در دوره گزارش می‌شوند. سود ناخالص از مبلغ ثبت‌شدهٔ فروش و بهای کالای فروش‌رفته محاسبه می‌شود."
    >
      <div className="space-y-4">
        <StockDateFilter value={period} onChange={setPeriod} />
        <FormField id={id} label="کانال فروش">
          {(control) => (
            <Select
              {...control}
              value={channel}
              onValueChange={setChannel}
              options={[
                anyChannel,
                ...Object.entries(orderChannelLabels).map(([value, label]) => ({ value, label })),
              ]}
            />
          )}
        </FormField>
        {!valid ? (
          <Alert tone="warning">بازهٔ معتبر با حداکثر ۳۶۷ روز وارد کنید.</Alert>
        ) : report === null ? (
          <LoadError onRetry={() => setRevision((value) => value + 1)} />
        ) : report === undefined ? (
          <p role="status">در حال دریافت عملکرد فروش…</p>
        ) : (
          <>
            <FinanceBars
              title="سود ناخالص به تفکیک کانال"
              format={moneyBigInt}
              unknownLabel="نامشخص"
              entries={report.rows.map((row) => ({
                key: row.channel,
                label: orderChannelLabels[row.channel],
                amount: row.grossProfitToman === null ? null : BigInt(row.grossProfitToman),
              }))}
            />
            <ResponsiveDataView
              rows={report.rows}
              getRowKey={({ channel }) => channel}
              compact
              caption="عملکرد فروش به تفکیک کانال"
              mobileLabel="عملکرد کانال‌های فروش"
              columns={[
                { id: 'channel', header: 'کانال', cell: (row) => orderChannelLabels[row.channel] },
                {
                  id: 'quantity',
                  header: 'تعداد فروش',
                  cell: (row) => formatStockAmount(row.soldQuantity),
                },
                { id: 'weight', header: 'وزن فروش', cell: (row) => grams(row.soldWeightGrams) },
                {
                  id: 'returned',
                  header: 'تعداد مرجوعی',
                  cell: (row) => formatStockAmount(row.returnedQuantity),
                },
                { id: 'net', header: 'فروش خالص', cell: (row) => money(row.netSalesToman) },
                {
                  id: 'cost',
                  header: 'بهای کالای فروش‌رفته',
                  cell: (row) => money(row.costOfSalesToman),
                },
                { id: 'gross', header: 'سود ناخالص', cell: (row) => money(row.grossProfitToman) },
              ]}
              renderMobileCard={(row) => (
                <article className="space-y-1 rounded-lg border border-[var(--admin-color-border)] p-3 text-sm">
                  <h3 className="font-bold">{orderChannelLabels[row.channel]}</h3>
                  <p>
                    فروش {formatStockAmount(row.soldQuantity)} · {grams(row.soldWeightGrams)} ·
                    مرجوعی {formatStockAmount(row.returnedQuantity)}
                  </p>
                  <p>فروش خالص {money(row.netSalesToman)}</p>
                  <p>بهای کالای فروش‌رفته {money(row.costOfSalesToman)}</p>
                  <p>سود ناخالص {money(row.grossProfitToman)}</p>
                </article>
              )}
            />
            {report.rows.some((row) => row.grossProfitToman === null) && (
              <p className="text-sm text-[var(--admin-color-muted)]">
                سود بعضی کانال‌ها به‌دلیل بهای نامشخص یا تطبیق‌نیافتن سند فروش یا مرجوعی نامشخص است.
              </p>
            )}
          </>
        )}
      </div>
    </Card>
  );
}
