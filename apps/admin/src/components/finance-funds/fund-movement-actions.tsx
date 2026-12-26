'use client';

import type { components } from '@hamidian/contracts';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { DataTable } from '@/components/ui/data-table';
import { Dialog, DialogContent, DialogTrigger } from '@/components/ui/dialog';
import { DualCalendarPicker } from '@/components/ui/dual-calendar-picker';
import { Textarea } from '@/components/ui/form-control';
import { FormField } from '@/components/ui/form-field';
import { requestFinanceResource, FinanceRequestError } from '@/lib/finance/resource-client';
import { formatCalendarDay } from '@/lib/presentation/dual-calendar';
import { formatAdminInteger, toPersianDigits } from '@/lib/presentation/formatters';
import { fundsEndpoint } from './finance-fund-form';
import {
  exactAmount,
  movementNames,
  unit,
  type Fund,
  type Movement,
  type MovementKind,
} from './fund-movement-display';
import { FundMovementForm } from './fund-movement-form';

export type FundMovementAccess = {
  canRecord: boolean;
  canCorrect: boolean;
  canReadDocuments: boolean;
  canWriteDocuments: boolean;
  canSelectAccount: boolean;
  canManageAccounts: boolean;
};
type Page = components['schemas']['FundMovementsPageDto'];
type Document = components['schemas']['FinanceDocumentDto'];

export function FundMovementActions({
  fund,
  access,
  onChanged,
}: {
  fund: Fund;
  access: FundMovementAccess;
  onChanged: (message: string) => void;
}) {
  const [kind, setKind] = useState<MovementKind | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const hasHoldings = fund.positions.some(({ quantity }) => /[1-9]/.test(quantity));

  return (
    <div className="flex flex-wrap gap-2">
      {access.canRecord &&
        !fund.archivedAt &&
        (['DEPOSIT', 'WITHDRAW', 'CONVERT', 'TRANSFER'] as const).map((action) => (
          <Dialog
            key={action}
            open={kind === action}
            onOpenChange={(open) => setKind(open ? action : null)}
          >
            <DialogTrigger asChild>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={action !== 'DEPOSIT' && !hasHoldings}
              >
                {movementNames[action]}
              </Button>
            </DialogTrigger>
            <DialogContent
              title={movementNames[action]}
              description="گردش انجام‌شده خارج از سامانه را با مقادیر واقعی ثبت کنید."
            >
              {kind === action && (
                <FundMovementForm
                  fund={fund}
                  kind={action}
                  access={access}
                  onSaved={() => {
                    setKind(null);
                    onChanged('گردش صندوق ثبت شد.');
                  }}
                />
              )}
            </DialogContent>
          </Dialog>
        ))}
      <Dialog open={historyOpen} onOpenChange={setHistoryOpen}>
        <DialogTrigger asChild>
          <Button type="button" variant="outline" size="sm">
            سابقهٔ گردش
          </Button>
        </DialogTrigger>
        <DialogContent size="lg" title="سابقهٔ گردش صندوق" description={fund.name}>
          {historyOpen && <MovementHistory fund={fund} access={access} onChanged={onChanged} />}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function MovementHistory({
  fund,
  access,
  onChanged,
}: {
  fund: Fund;
  access: FundMovementAccess;
  onChanged: (message: string) => void;
}) {
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [data, setData] = useState<{ page: number; revision: number; result: Page | null }>();
  const [selected, setSelected] = useState<Movement>();
  const base = `${fundsEndpoint}/${fund.id}/movements`;

  useEffect(() => {
    const controller = new AbortController();
    void requestFinanceResource<Page>(base + '?page=' + page, { signal: controller.signal })
      .then((result) => {
        if (!controller.signal.aborted) setData({ page, revision, result });
      })
      .catch(() => {
        if (!controller.signal.aborted) setData({ page, revision, result: null });
      });
    return () => controller.abort();
  }, [base, page, revision]);

  const result = data?.page === page && data.revision === revision ? data.result : undefined;
  if (result === undefined) return <p role="status">در حال خواندن سابقه…</p>;
  if (!result)
    return (
      <div role="alert">
        دریافت سابقه ممکن نشد.{' '}
        <Button size="sm" variant="outline" onClick={() => setRevision(revision + 1)}>
          تلاش دوباره
        </Button>
      </div>
    );
  if (!result.rows.length) return <p>گردشی برای این صندوق ثبت نشده است.</p>;
  const current = selected && result.rows.find(({ id }) => id === selected.id);
  return (
    <div className="space-y-4">
      <DataTable
        caption="رویدادهای صندوق"
        rows={result.rows}
        getRowKey={(row) => row.id}
        columns={[
          {
            id: 'day',
            header: 'تاریخ',
            cell: (row) => toPersianDigits(formatCalendarDay(Date.parse(row.day), 'persian')),
          },
          {
            id: 'kind',
            header: 'نوع گردش',
            cell: (row) =>
              movementNames[row.kind] +
              (row.kind === 'TRANSFER'
                ? row.targetFundId === fund.id
                  ? ' ورودی'
                  : ' خروجی'
                : '') +
              (row.reversed ? ' · اصلاح‌شده' : ''),
          },
          {
            id: 'quantity',
            header: 'مقدار',
            cell: (row) => exactAmount(row.quantity, unit(row.asset)),
          },
          {
            id: 'detail',
            header: 'جزئیات',
            cell: (row) => (
              <Button type="button" size="sm" variant="outline" onClick={() => setSelected(row)}>
                مشاهده
              </Button>
            ),
          },
        ]}
      />
      {result.total > result.limit && (
        <nav aria-label="صفحه‌بندی سابقهٔ صندوق" className="flex items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={page <= 1}
            onClick={() => setPage(page - 1)}
          >
            قبلی
          </Button>
          <span>صفحهٔ {formatAdminInteger(page)}</span>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={page * result.limit >= result.total}
            onClick={() => setPage(page + 1)}
          >
            بعدی
          </Button>
        </nav>
      )}
      {current && (
        <MovementDetail
          key={current.id}
          row={current}
          base={base}
          access={access}
          canReverse={
            !fund.archivedAt &&
            page === 1 &&
            result.rows.find(({ kind, reversed }) => kind !== 'REVERSAL' && !reversed)?.id ===
              current.id
          }
          onReversed={() => {
            setSelected(undefined);
            setRevision(revision + 1);
            onChanged('سند جبرانی گردش ثبت شد.');
          }}
        />
      )}
    </div>
  );
}

export function MovementDetail({
  row,
  base,
  access,
  canReverse,
  onReversed,
}: {
  row: Movement;
  base: string;
  access: FundMovementAccess;
  canReverse: boolean;
  onReversed: () => void;
}) {
  const path = base + '/' + row.id;
  const [docs, setDocs] = useState<Document[] | null>();
  const [reversing, setReversing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const previous = useRef<{ key: string; id: string } | undefined>(undefined);

  useEffect(() => {
    if (!access.canReadDocuments) return;
    const controller = new AbortController();
    void requestFinanceResource<Document[]>(path + '/documents', { signal: controller.signal })
      .then((value) => {
        if (!controller.signal.aborted) setDocs(value);
      })
      .catch(() => {
        if (!controller.signal.aborted) setDocs(null);
      });
    return () => controller.abort();
  }, [access.canReadDocuments, path]);

  async function reverse(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const fields = new FormData(event.currentTarget);
    const reason = String(fields.get('reason') ?? '').trim();
    const day = String(fields.get('day') ?? '');
    if (!day || !reason) return setError('تاریخ و دلیل ثبت اصلاح را وارد کنید.');
    const key = JSON.stringify({ reason, day });
    if (previous.current?.key !== key) previous.current = { key, id: crypto.randomUUID() };
    setSaving(true);
    setError('');
    try {
      await requestFinanceResource(path + '/reverse', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: previous.current.id, day, reason }),
      });
      onReversed();
    } catch (issue) {
      setError(
        issue instanceof FinanceRequestError && issue.status === 409
          ? 'این گردش در وضعیت فعلی قابل اصلاح نیست. آخرین گردش و وضعیت دوره را بررسی کنید.'
          : issue instanceof Error
            ? issue.message
            : 'ثبت اصلاح ممکن نشد.',
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <section
      aria-label="جزئیات گردش"
      className="space-y-2 rounded-xl border border-[var(--admin-color-border)] p-3 text-sm"
    >
      <h3 className="font-bold">{movementNames[row.kind]}</h3>
      {row.targetAsset && row.targetQuantity && (
        <p>دریافت واقعی: {exactAmount(row.targetQuantity, unit(row.targetAsset))}</p>
      )}
      {row.transactionRate && (
        <p>
          نرخ واقعی:{' '}
          {exactAmount(
            row.transactionRate,
            row.kind === 'DEPOSIT' ? 'تومان برای هر دلار' : unit(row.asset),
          )}
          {row.targetAsset ? ' به ازای یک ' + unit(row.targetAsset) : ''}
        </p>
      )}
      {row.feeAsset && row.feeQuantity && (
        <p>کارمزد: {exactAmount(row.feeQuantity, unit(row.feeAsset))}</p>
      )}
      <p>
        بهای ثبت‌شده:{' '}
        {(row.sourceCostToman ?? row.targetCostToman)
          ? exactAmount((row.sourceCostToman ?? row.targetCostToman)!, 'تومان')
          : 'نامشخص'}
      </p>
      {row.reason && <p className="break-words">علت: {row.reason}</p>}
      {row.destination && <p className="break-words">مقصد: {row.destination}</p>}
      {row.note && <p className="break-words">{row.note}</p>}
      {access.canReadDocuments &&
        (docs === null ? (
          <p>خواندن مستندات ممکن نشد.</p>
        ) : docs?.length ? (
          <ul className="space-y-1">
            {docs.map((file, index) => (
              <li key={file.id}>
                <a className="underline" href={path + '/documents/' + file.id}>
                  دریافت مستند {formatAdminInteger(index + 1)}
                </a>
              </li>
            ))}
          </ul>
        ) : (
          docs && <p>مستندی ثبت نشده است.</p>
        ))}
      {access.canCorrect && canReverse && !reversing && (
        <Button type="button" variant="outline" size="sm" onClick={() => setReversing(true)}>
          ثبت سند جبرانی
        </Button>
      )}
      {reversing && (
        <form onSubmit={reverse} className="space-y-3">
          <DualCalendarPicker label="تاریخ اصلاح" name="day" kind="date" required />
          <FormField id={'reverse-fund-' + row.id} label="دلیل اصلاح" required>
            {(control) => <Textarea {...control} name="reason" maxLength={500} required rows={2} />}
          </FormField>
          {error && <p role="alert">{error}</p>}
          <Button type="submit" disabled={saving}>
            {saving ? 'در حال ثبت…' : 'تأیید سند جبرانی'}
          </Button>
        </form>
      )}
    </section>
  );
}
