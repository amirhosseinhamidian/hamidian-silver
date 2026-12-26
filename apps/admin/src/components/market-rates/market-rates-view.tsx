'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { DataTable } from '@/components/ui/data-table';
import { Textarea } from '@/components/ui/form-control';
import { FormField } from '@/components/ui/form-field';
import { MoneyInput } from '@/components/ui/money-input';
import { Select } from '@/components/ui/select';
import { requestFinanceResource, FinanceRequestError } from '@/lib/finance/resource-client';
import {
  formatAdminDateTime,
  formatAdminToman,
  parseAdminWholeToman,
} from '@/lib/presentation/formatters';
import {
  marketRateEndpoint,
  marketRateLabels,
  MarketRateValue,
  RateSource,
  useMarketRates,
  type MarketRate,
  type MarketRateSnapshot,
} from './market-rates';

const choices = Object.entries(marketRateLabels).map(([value, label]) => ({ value, label }));
const panel =
  'rounded-xl border border-[var(--admin-color-border)] bg-[var(--admin-color-surface)] p-4';

export function MarketRatesView({ canApprove }: { canApprove: boolean }) {
  const { rates, error, refresh } = useMarketRates();
  const [symbol, setSymbol] = useState<MarketRate['symbol']>('USD');
  const [history, setHistory] = useState<{ symbol: string; rows: MarketRateSnapshot[] | null }>();
  const [version, setVersion] = useState(0);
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
      .then((rows) => setHistory({ symbol, rows }))
      .catch(() => {
        if (!controller.signal.aborted) setHistory({ symbol, rows: null });
      });
    return () => controller.abort();
  }, [symbol, version]);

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
    const data = { symbol, amountToman: String(value), reason: reason.trim() };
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
      setSuccess('نرخ دستی در سابقه ثبت شد. هنگام نبود نرخ تازهٔ خودکار نمایش داده می‌شود.');
      setVersion((count) => count + 1);
      await refresh();
    } catch (caught) {
      if (caught instanceof FinanceRequestError && caught.status === 409) {
        previous.current = null;
      }
      setFailure(caught instanceof Error ? caught.message : 'ثبت نرخ دستی ممکن نشد.');
    } finally {
      setSaving(false);
    }
  }

  const currentHistory = history?.symbol === symbol ? history : undefined;
  return (
    <div className="space-y-5">
      {error && (
        <p role="alert" className={panel}>
          ارتباط با نرخ بازار برقرار نشد.{' '}
          <Button type="button" variant="outline" size="sm" onClick={() => void refresh()}>
            تلاش دوباره
          </Button>
        </p>
      )}
      {!rates && !error && (
        <p role="status" className={panel}>
          در حال دریافت نرخ بازار…
        </p>
      )}
      {rates && (
        <ul
          aria-label="نرخ‌های بازار به تومان"
          className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3"
        >
          {rates.map((rate) => (
            <li key={rate.symbol} className={panel + ' grid gap-1 text-sm'}>
              <MarketRateValue rate={rate} connectionLost={error} />
            </li>
          ))}
        </ul>
      )}
      <section className={panel + ' space-y-3'}>
        <h2 className="font-bold">سابقهٔ نرخ</h2>
        <FormField id="market-rate-symbol" label="دارایی" className="max-w-xs">
          {(control) => (
            <Select
              {...control}
              value={symbol}
              options={choices}
              disabled={saving}
              onValueChange={(value) => setSymbol(value as MarketRate['symbol'])}
            />
          )}
        </FormField>
        {!currentHistory && <p role="status">در حال خواندن سابقه…</p>}
        {currentHistory?.rows === null && (
          <p role="alert">
            دریافت سابقه ممکن نشد.{' '}
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setVersion((count) => count + 1)}
            >
              تلاش دوباره
            </Button>
          </p>
        )}
        {currentHistory?.rows && (
          <DataTable
            caption="آخرین نرخ‌های ثبت‌شده برای دارایی انتخاب‌شده"
            rows={currentHistory.rows}
            getRowKey={(row) => row.id}
            columns={[
              {
                id: 'time',
                header: 'زمان نرخ',
                cell: (row) => formatAdminDateTime(row.observedAt),
              },
              {
                id: 'price',
                header: 'نرخ',
                cell: (row) => formatAdminToman(Number(row.amountToman)),
              },
              { id: 'source', header: 'منبع', cell: (row) => <RateSource source={row.source} /> },
              { id: 'reason', header: 'دلیل ثبت دستی', cell: (row) => row.reason ?? '—' },
            ]}
          />
        )}
      </section>
      {canApprove && (
        <form onSubmit={save} className={panel + ' max-w-2xl space-y-3'}>
          <h2 className="font-bold">ثبت نرخ دستی {marketRateLabels[symbol]}</h2>
          <FormField id="manual-rate-amount" label="نرخ هر واحد به تومان" required>
            {(control) => (
              <MoneyInput
                {...control}
                value={amount}
                onChange={(event) => setAmount(event.currentTarget.value)}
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
                required
                minLength={3}
                maxLength={500}
                disabled={saving}
              />
            )}
          </FormField>
          <Button type="submit" disabled={saving}>
            {saving ? 'در حال ثبت…' : 'ثبت نرخ دستی'}
          </Button>
          {failure && <p role="alert">{failure}</p>}
          {success && <p role="status">{success}</p>}
        </form>
      )}
    </div>
  );
}
