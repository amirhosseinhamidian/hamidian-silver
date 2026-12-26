'use client';

import type { components } from '@hamidian/contracts';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { DataTable } from '@/components/ui/data-table';
import { Dialog, DialogContent, DialogTrigger } from '@/components/ui/dialog';
import { DualCalendarPicker } from '@/components/ui/dual-calendar-picker';
import { Textarea } from '@/components/ui/form-control';
import { FormField } from '@/components/ui/form-field';
import { MoneyInput } from '@/components/ui/money-input';
import { FinanceRequestError, requestFinanceResource } from '@/lib/finance/resource-client';
import { formatAdminDateTime, toAsciiDigits, toPersianDigits } from '@/lib/presentation/formatters';
import { formatCalendarDay } from '@/lib/presentation/dual-calendar';
import { fundAllocationLabels, fundsEndpoint } from './finance-fund-form';
import { exactAmount } from './fund-movement-display';

type Preview = components['schemas']['FundAllocationPreviewDto'];
const endpoint = fundsEndpoint + '/allocations';
const blockers: Record<components['schemas']['FundAllocationBlocker'], string> = {
  MONTH_OPEN: 'ماه انتخاب‌شده هنوز پایان نیافته است.',
  INCOMPLETE: 'سود پس از مالیات این ماه کامل نیست.',
  NO_PROFIT: 'سود مثبت قابل تخصیص در این ماه وجود ندارد.',
  NO_PROPOSAL: 'قاعده‌های این ماه مبلغ قابل تخصیصی ایجاد نکرده‌اند.',
  PERCENT_LIMIT: 'مجموع درصدها بیشتر از ۱۰۰٪ است.',
  PROFIT_LIMIT: 'مجموع پیشنهادها از سود پس از مالیات بیشتر است.',
  LIQUIDITY_UNKNOWN: 'مدیر باید مبلغ و مرجع بررسی نقدینگی آزاد را ثبت کند.',
  LIQUIDITY_LIMIT: 'مبلغ پیشنهادی از نقدینگی آزاد بیشتر است.',
  LEDGER_UNAVAILABLE: 'برای روز ثبت، دفتر حسابداری باید فعال و دوره باز باشد.',
};

export function FundAllocationPanel({
  canApprove,
  onApproved,
}: {
  canApprove: boolean;
  onApproved: () => void;
}) {
  const [month, setMonth] = useState('');
  const [version, setVersion] = useState(0);
  const [data, setData] = useState<{ key: string; result: Preview | null }>();
  const [open, setOpen] = useState(false);
  const key = month + ':' + version;

  useEffect(() => {
    const controller = new AbortController();
    const url = month ? endpoint + '?' + new URLSearchParams({ month }) : endpoint;
    void requestFinanceResource<Preview>(url, { signal: controller.signal })
      .then((result) => !controller.signal.aborted && setData({ key, result }))
      .catch(() => !controller.signal.aborted && setData({ key, result: null }));
    return () => controller.abort();
  }, [key, month]);

  const result = data?.key === key ? data.result : undefined;
  const date = (value: string) => toPersianDigits(formatCalendarDay(Date.parse(value), 'persian'));
  return (
    <section className="min-w-0 space-y-3 rounded-xl border border-[var(--admin-color-border)] bg-[var(--admin-color-surface)] p-4">
      <h2 className="text-lg font-bold">پیشنهاد تخصیص سود ماهانه</h2>
      <div className="flex flex-wrap items-end gap-2">
        <DualCalendarPicker
          label="تاریخی از ماه مورد بررسی"
          kind="date"
          value={month || result?.month || ''}
          onChange={setMonth}
        />
        {result?.previousMonth && (
          <Button variant="outline" onClick={() => setMonth(result.previousMonth ?? '')}>
            ماه قبل
          </Button>
        )}
        {month && (
          <Button variant="outline" onClick={() => setMonth('')}>
            آخرین ماه کامل
          </Button>
        )}
        <Button variant="ghost" size="sm" onClick={() => setVersion((value) => value + 1)}>
          به‌روزرسانی پیشنهاد
        </Button>
      </div>
      {result === undefined && <p role="status">در حال دریافت پیشنهاد…</p>}
      {result === null && (
        <p role="alert">
          خواندن پیشنهاد ممکن نشد.{' '}
          <Button size="sm" variant="outline" onClick={() => setVersion(version + 1)}>
            تلاش دوباره
          </Button>
        </p>
      )}
      {result && (
        <>
          <dl className="grid gap-2 text-sm sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <dt>دورهٔ شمسی</dt>
              <dd className="font-bold">
                {date(result.month)} تا {date(result.endDay)}
              </dd>
            </div>
            <div>
              <dt>سود پس از مالیات</dt>
              <dd className="font-bold">
                {result.profit.amountToman === null
                  ? 'نامشخص'
                  : exactAmount(result.profit.amountToman, 'تومان')}
                {result.profit.quality === 'ESTIMATED' && ' · تخمینی'}
                {result.profit.quality === 'INCOMPLETE' &&
                  result.profit.amountToman !== null &&
                  ' · ناقص'}
              </dd>
            </div>
            <div>
              <dt>مجموع قواعد درصدی</dt>
              <dd className="font-bold">{exactAmount(result.totalPercent, '٪')}</dd>
            </div>
            <div>
              <dt>{result.approval ? 'تخصیص مصوب' : 'مجموع پیشنهاد'}</dt>
              <dd className="font-bold">{exactAmount(result.totalToman, 'تومان')}</dd>
            </div>
          </dl>
          {result.lines.length > 0 && (
            <DataTable
              caption="مبلغ تخصیص به تفکیک صندوق"
              rows={result.lines}
              getRowKey={(row) => row.fundId}
              columns={[
                { id: 'fund', header: 'صندوق', cell: (row) => row.fundName },
                {
                  id: 'rule',
                  header: 'قاعدهٔ ماهانه',
                  cell: (row) =>
                    fundAllocationLabels[row.allocationMode] +
                    ' · ' +
                    exactAmount(
                      row.allocationValue,
                      row.allocationMode === 'PERCENT' ? '٪' : 'تومان',
                    ),
                },
                {
                  id: 'amount',
                  header: 'مبلغ',
                  cell: (row) =>
                    row.amountToman === null ? 'نامشخص' : exactAmount(row.amountToman, 'تومان'),
                },
              ]}
            />
          )}
          {result.blockers.length > 0 && (
            <ul className="list-inside list-disc space-y-1 text-sm" aria-label="شرایط تخصیص">
              {result.blockers.map((blocker) => (
                <li key={blocker}>{blockers[blocker]}</li>
              ))}
            </ul>
          )}
          {result.approval && (
            <div className="space-y-1 rounded-lg bg-[var(--admin-color-surface-muted)] p-3 text-sm">
              <p className="font-bold">
                تأیید در {formatAdminDateTime(result.approval.recordedAt)}
              </p>
              <p>نقدینگی آزاد ثبت‌شده {exactAmount(result.approval.liquidityToman, 'تومان')}</p>
              <p className="break-words">مرجع بررسی «{result.approval.evidence}»</p>
            </div>
          )}
          {canApprove &&
            !result.approval &&
            result.blockers.every((blocker) => blocker === 'LIQUIDITY_UNKNOWN') && (
              <Dialog open={open} onOpenChange={setOpen}>
                <DialogTrigger asChild>
                  <Button>بررسی نقدینگی و تأیید</Button>
                </DialogTrigger>
                <DialogContent
                  title="تأیید تخصیص سود"
                  description="این تأیید، مبلغ را در دفتر تخصیص ثبت می‌کند. واریز یا خرید دارایی از مسیر ثبت گردش صندوق انجام می‌شود."
                >
                  {open && (
                    <ApproveAllocation
                      key={result.revision}
                      proposal={result}
                      onSaved={() => {
                        setOpen(false);
                        setVersion((value) => value + 1);
                        onApproved();
                      }}
                    />
                  )}
                </DialogContent>
              </Dialog>
            )}
        </>
      )}
    </section>
  );
}

function ApproveAllocation({ proposal, onSaved }: { proposal: Preview; onSaved: () => void }) {
  const requestId = useRef('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const data = new FormData(event.currentTarget);
    const input = toAsciiDigits(String(data.get('liquidityToman') ?? '').trim());
    const liquidityToman = /^\d+$|^\d{1,3}(?:[٬,]\d{3})+$/.test(input)
      ? input.replace(/[٬,]/g, '').replace(/^0+(?=\d)/, '')
      : '';
    const evidence = String(data.get('evidence') ?? '').trim();
    if (!/^(?:0|[1-9]\d{0,17})$/.test(liquidityToman) || !evidence) {
      setError('مبلغ صحیح و مرجع بررسی نقدینگی را وارد کنید.');
      return;
    }
    if (BigInt(liquidityToman) < BigInt(proposal.totalToman)) {
      setError(blockers.LIQUIDITY_LIMIT);
      return;
    }
    requestId.current ||= crypto.randomUUID();
    setError('');
    setSaving(true);
    try {
      await requestFinanceResource(endpoint + '/approve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: requestId.current,
          month: proposal.month,
          revision: proposal.revision,
          liquidityToman,
          evidence,
        }),
      });
      onSaved();
    } catch (failure) {
      setError(
        failure instanceof FinanceRequestError && failure.status === 409
          ? 'شرایط تخصیص تغییر کرده است. این پنجره را ببندید و پیشنهاد را دوباره بخوانید.'
          : 'ثبت تأیید ممکن نشد. می‌توانید ارسال را دوباره امتحان کنید.',
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="space-y-3" onSubmit={submit}>
      <p className="text-sm">
        مبلغ تخصیص {exactAmount(proposal.totalToman, 'تومان')}
        {proposal.profit.quality === 'ESTIMATED' && ' · بر پایه سود تخمینی'}
      </p>
      <FormField id="allocation-liquid" label="نقدینگی آزاد (تومان)" required>
        {(control) => (
          <MoneyInput {...control} name="liquidityToman" wholeToman required disabled={saving} />
        )}
      </FormField>
      <p className="text-xs text-[var(--admin-color-muted)]">
        ماندهٔ قابل استفاده پس از کسر تعهدات و تخصیص‌های قبلی را وارد کنید.
      </p>
      <FormField id="allocation-evidence" label="مرجع بررسی نقدینگی" required>
        {(control) => (
          <Textarea {...control} name="evidence" required maxLength={160} disabled={saving} />
        )}
      </FormField>
      {error && (
        <p role="alert" className="text-sm text-[var(--admin-color-danger)]">
          {error}
        </p>
      )}
      <Button type="submit" disabled={saving}>
        {saving ? 'در حال ثبت…' : 'تأیید تخصیص سود'}
      </Button>
    </form>
  );
}
