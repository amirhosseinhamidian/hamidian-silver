'use client';

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import type { components } from '@hamidian/contracts';
import { Button } from '@/components/ui/button';
import { Dialog, DialogClose, DialogContent, DialogTrigger } from '@/components/ui/dialog';
import { DualCalendarPicker } from '@/components/ui/dual-calendar-picker';
import { Input } from '@/components/ui/form-control';
import { Select } from '@/components/ui/select';
import {
  accountKindLabels,
  requestFinanceAccount,
  type FinancialAccount,
} from '@/components/finance-accounts/finance-account-picker';
import { formatAdminDateTime, toAsciiDigits } from '@/lib/presentation/formatters';
import { paymentTehranTimestamp } from '@/lib/payments/payment-accounting-client';

type Schemas = components['schemas'];
type OpeningStatus = Schemas['FinanceOpeningStatusDto'];
type Opening = Schemas['FinanceOpeningRecordDto'];
type Preview = Schemas['FinanceOpeningPreviewDto'];
type Row = Schemas['FinanceOpeningRowDto'];
type Adjustment = Schemas['FinanceOpeningAdjustmentDto'];
type Transition = Schemas['OpeningTransitionCandidatesDto'];
type PositionDraft = { key: number; kind: Schemas['OpeningPositionInputDto']['kind'] };

const positionLabels = {
  OWN_INVENTORY: 'موجودی اختصاصی',
  FUND_ASSET: 'دارایی صندوق‌ها',
  CUSTOMER_ADVANCE: 'پیش‌دریافت مشتریان',
  CUSTOMER_REFUND_DUE: 'تعهد استرداد به مشتریان',
  SUPPLIER_PAYABLE: 'بدهی به تأمین‌کنندگان',
  OTHER_LIABILITY: 'سایر تعهدات باز',
} satisfies Record<PositionDraft['kind'], string>;

const kindLabels = { ...accountKindLabels, ...positionLabels };
const positionOptions = Object.entries(positionLabels).map(([value, label]) => ({ value, label }));
const panel = 'space-y-4 rounded-xl border border-[var(--admin-color-border)] p-4 sm:p-5';
const money = new Intl.NumberFormat('fa-IR', { maximumFractionDigits: 0 });

export function FinanceOpeningView({
  canApprove,
  canCorrect,
}: {
  canApprove: boolean;
  canCorrect: boolean;
}) {
  const [status, setStatus] = useState<OpeningStatus | null>(null);
  const [accounts, setAccounts] = useState<FinancialAccount[]>([]);
  const [startDay, setStartDay] = useState('');
  const [positions, setPositions] = useState<PositionDraft[]>([]);
  const positionKey = useRef(0);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [transition, setTransition] = useState<Transition | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);

  useEffect(() => {
    const abort = new AbortController();
    async function load() {
      const current = await requestOpening<OpeningStatus>('', undefined, abort.signal);
      const roster =
        canApprove && !current.opening
          ? await requestFinanceAccount<FinancialAccount[]>('', { signal: abort.signal })
          : [];
      if (abort.signal.aborted) return;
      setAccounts(roster);
      setStatus(current);
    }
    void load().catch(() => {
      if (!abort.signal.aborted) setError('اطلاعات افتتاحیه بارگیری نشد.');
    });
    return () => abort.abort();
  }, [canApprove]);

  async function run(action: () => Promise<void>) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await action();
      return true;
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : 'عملیات انجام نشد.');
      return false;
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  function buildPreview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void run(async () => {
      setPreview(null);
      const data: Schemas['PreviewFinanceOpeningDto'] = {
        startDay,
        accounts: accounts.map(({ id }) => ({ accountId: id, ...amountFields(form, id) })),
        positions: positions.map(({ key, kind }) => ({
          kind,
          label: field(form, `label-${key}`),
          sourceRef: field(form, `source-${key}`),
          ...amountFields(form, String(key)),
        })),
      };
      if (transition && (transition.advances.length || transition.receipts.length)) {
        data.transition = {
          evidenceRef: field(form, 'transition-evidence'),
          bankReceipts: transition.receipts
            .filter(({ needsBankEvidence }) => needsBankEvidence)
            .map(({ attemptId }) => {
              const receivedAt = paymentTehranTimestamp(field(form, `received-${attemptId}`));
              if (!receivedAt) throw new Error('تاریخ و ساعت واقعی وصول را وارد کنید.');
              return {
                attemptId,
                accountId: field(form, `bank-${attemptId}`),
                bankReference: field(form, `reference-${attemptId}`),
                receivedAt,
              };
            }),
        };
      }
      setPreview(await requestOpening<Preview>('/preview', data));
    });
  }

  async function confirm() {
    if (!preview) return;
    await run(async () => {
      try {
        const opening = await requestOpening<Opening>('/confirm', {
          token: preview.token,
          confirmed: true,
        });
        setStatus({ opening, period: null });
        setNotice('تاریخ شروع و مانده‌های اولیه ثبت شدند.');
      } catch (issue) {
        const current = await requestOpening<OpeningStatus>('').catch(() => null);
        if (!current?.opening) {
          if (current)
            setAccounts(await requestFinanceAccount<FinancialAccount[]>().catch(() => accounts));
          throw issue;
        }
        setStatus(current);
        setNotice('افتتاحیه ثبت شده است.');
      } finally {
        setConfirmOpen(false);
        setPreview(null);
      }
    });
  }

  const opening = status?.opening;

  return (
    <div className="space-y-6 pt-6">
      {error && (
        <p role="alert" className="text-[var(--admin-color-danger)]">
          {error}
        </p>
      )}
      {notice && <p role="status">{notice}</p>}
      {!status && !error && <p role="status">در حال بارگیری افتتاحیه…</p>}
      {status && !opening && !canApprove && <p>افتتاحیه هنوز به تأیید مدیر نرسیده است.</p>}

      {status && !opening && canApprove && (
        <>
          <form onSubmit={buildPreview} onChange={() => setPreview(null)} className={panel}>
            <fieldset disabled={busy} className="space-y-5">
              <div className="max-w-sm">
                <DualCalendarPicker
                  name="startDay"
                  label="تاریخ شروع حسابداری"
                  kind="date"
                  value={startDay}
                  onChange={(value) => {
                    setStartDay(value);
                    setPreview(null);
                    setTransition(null);
                  }}
                  required
                />
              </div>
              <p className="text-sm text-[var(--admin-color-muted)]">
                مانده‌ها را در ابتدای روز انتخاب‌شده به وقت تهران وارد کنید. مبلغ خالی با وضعیت
                نامعلوم ثبت می‌شود. برای مبلغ تأییدشده، از جمله صفر، مرجع مستند وارد کنید.
              </p>
              <section className="space-y-3" aria-label="سفارش‌ها و وصول‌های دورهٔ انتقال">
                <Button
                  type="button"
                  variant="outline"
                  disabled={!startDay || busy}
                  onClick={() =>
                    void run(async () => {
                      setPreview(null);
                      setTransition(null);
                      setTransition(
                        await requestOpening<Transition>(
                          `/transition?day=${encodeURIComponent(startDay)}`,
                        ),
                      );
                    })
                  }
                >
                  بررسی سفارش‌ها و وصول‌های دورهٔ انتقال
                </Button>
                {transition && <TransitionFields transition={transition} accounts={accounts} />}
              </section>
              <h2 className="font-bold">حساب‌های مالی</h2>
              {!accounts.length && <p className="text-sm">حساب مالی ثبت نشده است.</p>}
              {accounts.map((account) => (
                <fieldset
                  key={account.id}
                  className="rounded-lg border border-[var(--admin-color-border)] p-3"
                >
                  <legend className="px-1 text-sm font-bold">
                    {account.label} · {accountKindLabels[account.kind]}
                  </legend>
                  <AmountFields fieldKey={account.id} />
                </fieldset>
              ))}
              <h2 className="font-bold">موجودی، دارایی صندوق‌ها و تعهدات باز</h2>
              {positions.map(({ key, kind }) => (
                <fieldset
                  key={key}
                  className="space-y-3 rounded-lg border border-[var(--admin-color-border)] p-3"
                >
                  <legend className="px-1 text-sm font-bold">{positionLabels[kind]}</legend>
                  <div className="grid gap-3 md:grid-cols-3">
                    <Select
                      aria-label="گروه قلم افتتاحیه"
                      value={kind}
                      disabled={busy}
                      options={positionOptions}
                      onValueChange={(value) => {
                        setPreview(null);
                        setPositions((all) =>
                          all.map((row) =>
                            row.key === key
                              ? { ...row, kind: value as PositionDraft['kind'] }
                              : row,
                          ),
                        );
                      }}
                    />
                    <Field label="عنوان قلم">
                      <Input name={`label-${key}`} maxLength={150} required />
                    </Field>
                    <Field label="شناسهٔ منبع">
                      <Input name={`source-${key}`} maxLength={120} required />
                    </Field>
                  </div>
                  <AmountFields fieldKey={String(key)} />
                  <Button
                    type="button"
                    variant="outline"
                    aria-label={`حذف قلم ${positionLabels[kind]}`}
                    onClick={() => {
                      setPreview(null);
                      setPositions((all) => all.filter((row) => row.key !== key));
                    }}
                  >
                    حذف قلم
                  </Button>
                </fieldset>
              ))}
              <div className="flex flex-wrap gap-3">
                <Button
                  type="button"
                  variant="outline"
                  disabled={positions.length >= 250}
                  onClick={() => {
                    const key = positionKey.current++;
                    setPreview(null);
                    setPositions((all) => [...all, { key, kind: 'OWN_INVENTORY' }]);
                  }}
                >
                  افزودن قلم افتتاحیه
                </Button>
                <Button type="submit" disabled={!startDay}>
                  {busy ? 'در حال بررسی…' : 'پیش‌نمایش مانده‌ها'}
                </Button>
              </div>
            </fieldset>
          </form>

          {preview && (
            <section aria-label="پیش‌نمایش افتتاحیه" className={panel}>
              <h2 className="font-bold">پیش‌نمایش افتتاحیه</h2>
              <p>شروع حسابداری دقیق از {formatAdminDateTime(preview.startAt)}</p>
              <OpeningTotals rows={preview.rows} />
              <OpeningRows rows={preview.rows} />
              {preview.transition && preview.transition.receipts.length > 0 && (
                <section aria-label="وصول‌های تأییدشدهٔ دورهٔ انتقال">
                  <h3 className="font-semibold">وصول‌های دورهٔ جدید از تاریخ شروع</h3>
                  <ul className="mt-2 space-y-1 text-sm">
                    {preview.transition.receipts.map(
                      ({ attemptId, orderNumber, amountToman, effectiveAt }) => (
                        <li key={attemptId}>
                          <bdi>{orderNumber}</bdi> · {displayAmount(String(amountToman))} ·{' '}
                          {formatAdminDateTime(effectiveAt)}
                        </li>
                      ),
                    )}
                  </ul>
                </section>
              )}
              <Dialog
                open={confirmOpen}
                onOpenChange={(open) => {
                  if (!busy) setConfirmOpen(open);
                }}
              >
                <DialogTrigger asChild>
                  <Button>ادامه به تأیید نهایی</Button>
                </DialogTrigger>
                <DialogContent
                  title="تأیید نهایی تاریخ شروع"
                  description={`آغاز حسابداری دقیق در ${formatAdminDateTime(preview.startAt)} ثبت می‌شود. تاریخ شروع دائمی است و اصلاح مانده‌ها از مسیر سند تعدیلی انجام می‌شود.`}
                  hideClose={busy}
                  footer={
                    <>
                      <DialogClose asChild>
                        <Button variant="outline" disabled={busy}>
                          بازگشت
                        </Button>
                      </DialogClose>
                      <Button disabled={busy} onClick={() => void confirm()}>
                        تأیید و ثبت افتتاحیه
                      </Button>
                    </>
                  }
                >
                  <p>
                    {money.format(preview.rows.filter((row) => row.amountToman === null).length)}{' '}
                    قلم نامعلوم در افتتاحیه باقی می‌ماند.
                  </p>
                </DialogContent>
              </Dialog>
            </section>
          )}
        </>
      )}

      {opening && (
        <>
          <section aria-label="افتتاحیهٔ ثبت‌شده" className={panel}>
            <h2 className="font-bold">شروع حسابداری دقیق</h2>
            <p>{formatAdminDateTime(opening.startAt)}</p>
            <p className="text-sm text-[var(--admin-color-muted)]">
              اطلاعات قبل از این مرز تاریخی است و کفایت داده برای محاسبهٔ سود باید بررسی شود.
            </p>
            <OpeningTotals rows={opening.rows} />
            <OpeningRows rows={opening.rows} adjustments={opening.adjustments} />
          </section>
          {canCorrect && (
            <AdjustmentForm
              opening={opening}
              busy={busy}
              onSubmit={(data) =>
                run(async () => {
                  const adjustment = await requestOpening<Adjustment>('/adjustments', data);
                  const current = await requestOpening<OpeningStatus>('').catch(() => null);
                  if (current?.opening) setStatus(current);
                  else if (!opening.adjustments.some(({ id }) => id === adjustment.id)) {
                    setStatus({
                      opening: { ...opening, adjustments: [...opening.adjustments, adjustment] },
                      period: null,
                    });
                  }
                  setNotice('سند تعدیلی ثبت شد.');
                })
              }
            />
          )}
          {opening.adjustments.length > 0 && (
            <section className={panel}>
              <h2 className="font-bold">سندهای تعدیلی</h2>
              <ul className="space-y-3">
                {opening.adjustments.map((entry) => (
                  <li key={entry.id} className="border-t border-[var(--admin-color-border)] pt-3">
                    <p className="font-semibold">
                      {opening.rows.find(({ id }) => id === entry.rowId)?.label}
                    </p>
                    <p className="text-sm">
                      از {displayAmount(entry.previousAmountToman)} به{' '}
                      {displayAmount(entry.amountToman)} · {formatAdminDateTime(entry.effectiveAt)}
                    </p>
                    <p className="break-words text-sm">
                      {entry.reason} · مستند <bdi>{entry.evidenceRef}</bdi>
                    </p>
                    <p className="break-all text-sm">
                      شناسهٔ سند <bdi>{entry.id}</bdi>
                    </p>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
    </div>
  );
}

function TransitionFields({
  transition,
  accounts,
}: {
  transition: Transition;
  accounts: FinancialAccount[];
}) {
  if (!transition.advances.length && !transition.receipts.length) {
    return (
      <p role="status" className="text-sm">
        سفارش یا وصولی برای انتقال از این مرز پیدا نشد.
      </p>
    );
  }
  const banks = accounts.filter(({ kind }) => kind === 'BANK');
  return (
    <div className="space-y-3">
      <Field label="مرجع آشتی سفارش‌ها و وصول‌های انتقالی">
        <Input name="transition-evidence" maxLength={160} required />
      </Field>
      <details className="rounded-lg border border-[var(--admin-color-border)] p-3">
        <summary className="cursor-pointer font-semibold">
          {money.format(transition.advances.length)} پیش‌دریافت سفارش در افتتاحیه
        </summary>
        <ul className="mt-2 space-y-1 text-sm">
          {transition.advances.map(({ orderId, orderNumber, amountToman }) => (
            <li key={orderId}>
              <bdi>{orderNumber}</bdi> · {displayAmount(amountToman)}
            </li>
          ))}
        </ul>
      </details>
      {transition.receipts.map(
        ({ attemptId, orderNumber, amountToman, effectiveAt, needsBankEvidence }) => (
          <fieldset
            key={attemptId}
            className="space-y-2 rounded-lg border border-[var(--admin-color-border)] p-3"
          >
            <legend className="px-1 text-sm font-semibold">
              وصول سفارش <bdi>{orderNumber}</bdi> · {displayAmount(String(amountToman))}
            </legend>
            {needsBankEvidence ? (
              <div className="grid gap-3 md:grid-cols-3">
                <Field label="حساب بانکی وصول">
                  <Select
                    name={`bank-${attemptId}`}
                    aria-label={`حساب بانکی سفارش ${orderNumber}`}
                    placeholder="انتخاب حساب"
                    required
                    options={banks.map(({ id, label }) => ({ value: id, label }))}
                  />
                </Field>
                <Field label="مرجع یکتای گردش بانک">
                  <Input name={`reference-${attemptId}`} minLength={4} maxLength={120} required />
                </Field>
                <DualCalendarPicker
                  name={`received-${attemptId}`}
                  label="تاریخ و ساعت واقعی وصول"
                  required
                />
              </div>
            ) : (
              <p className="text-sm">{formatAdminDateTime(effectiveAt)}</p>
            )}
          </fieldset>
        ),
      )}
    </div>
  );
}

function AdjustmentForm({
  opening,
  busy,
  onSubmit,
}: {
  opening: Opening;
  busy: boolean;
  onSubmit: (data: Schemas['AdjustFinanceOpeningDto']) => Promise<boolean | undefined>;
}) {
  const [rowId, setRowId] = useState('');
  const retry = useRef<{ payload: string; requestId: string } | null>(null);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!rowId) return;
    const element = event.currentTarget;
    const form = new FormData(element);
    const data = {
      rowId,
      amountToman: normalizeAmount(field(form, 'amount')),
      evidenceRef: field(form, 'evidence'),
      reason: field(form, 'reason'),
    };
    const payload = JSON.stringify(data);
    if (retry.current?.payload !== payload)
      retry.current = { payload, requestId: crypto.randomUUID() };
    void onSubmit({ ...data, requestId: retry.current.requestId }).then((saved) => {
      if (!saved) return;
      retry.current = null;
      setRowId('');
      element.reset();
    });
  }

  return (
    <form className={panel} onSubmit={submit}>
      <h2 className="font-bold">ثبت سند تعدیلی</h2>
      <fieldset disabled={busy} className="space-y-3">
        <Select
          aria-label="قلم افتتاحیه"
          required
          disabled={busy}
          value={rowId}
          onValueChange={setRowId}
          options={opening.rows.map((row) => ({
            value: row.id,
            label:
              row.sourceRef && !row.id.startsWith('account:')
                ? `${row.label} · ${row.sourceRef}`
                : row.label,
          }))}
        />
        <div className="grid gap-3 md:grid-cols-3">
          <Field label="ماندهٔ اصلاح‌شده (تومان)">
            <Input name="amount" dir="ltr" maxLength={30} required />
          </Field>
          <Field label="مرجع مستند">
            <Input name="evidence" maxLength={160} required />
          </Field>
          <Field label="دلیل تعدیل">
            <Input name="reason" maxLength={500} required />
          </Field>
        </div>
        <Button type="submit" disabled={!rowId}>
          {busy ? 'در حال ثبت…' : 'ثبت تعدیل'}
        </Button>
      </fieldset>
    </form>
  );
}

function OpeningTotals({ rows }: { rows: Row[] }) {
  const sums = new Map<Row['kind'], bigint>();
  let known = 0;
  for (const row of rows) {
    if (row.amountToman === null) continue;
    known++;
    sums.set(row.kind, (sums.get(row.kind) ?? BigInt(0)) + BigInt(row.amountToman));
  }

  return (
    <div className="space-y-2 rounded-lg bg-[var(--admin-color-surface-subtle)] p-3 text-sm">
      <p>
        {money.format(known)} قلم مستند · {money.format(rows.length - known)} قلم نامعلوم
      </p>
      {sums.size > 0 && (
        <dl aria-label="جمع مانده‌های مستند افتتاحیه" className="grid gap-2 sm:grid-cols-2">
          {[...sums].map(([kind, total]) => (
            <div key={kind} className="flex flex-wrap gap-2">
              <dt>{kindLabels[kind]}</dt>
              <dd className="font-semibold">{money.format(total)} تومان</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}

function OpeningRows({ rows, adjustments = [] }: { rows: Row[]; adjustments?: Adjustment[] }) {
  const latest = new Map(adjustments.map((adjustment) => [adjustment.rowId, adjustment]));
  return (
    <ul className="divide-y divide-[var(--admin-color-border)]">
      {rows.map((row) => {
        const adjustment = latest.get(row.id);
        const amount = adjustment?.amountToman ?? row.amountToman;
        const evidence = adjustment?.evidenceRef ?? row.evidenceRef;
        return (
          <li key={row.id} className="flex flex-wrap items-start justify-between gap-2 py-3">
            <div className="min-w-0">
              <p className="break-words font-semibold">{row.label}</p>
              <p className="break-words text-sm text-[var(--admin-color-muted)]">
                {kindLabels[row.kind]}
                {row.id.startsWith('position:') && row.sourceRef && (
                  <>
                    {' '}
                    · <bdi>{row.sourceRef}</bdi>
                  </>
                )}
              </p>
            </div>
            <div className="min-w-0 text-sm">
              <p className="font-semibold">{displayAmount(amount)}</p>
              {adjustment && <p>ماندهٔ ثبت‌شده در افتتاحیه {displayAmount(row.amountToman)}</p>}
              {evidence && (
                <p className="break-words">
                  مستند <bdi>{evidence}</bdi>
                </p>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block space-y-1 text-sm">
      <span>{label}</span>
      {children}
    </label>
  );
}

function AmountFields({ fieldKey }: { fieldKey: string }) {
  return (
    <div className="grid gap-3 md:grid-cols-2">
      <Field label="مانده (تومان)">
        <Input name={`amount-${fieldKey}`} dir="ltr" maxLength={30} />
      </Field>
      <Field label="مرجع مستند">
        <Input name={`evidence-${fieldKey}`} maxLength={160} />
      </Field>
    </div>
  );
}

function field(form: FormData, name: string) {
  return String(form.get(name) ?? '').trim();
}

function amountFields(form: FormData, key: string) {
  const amount = normalizeAmount(field(form, `amount-${key}`));
  return { amountToman: amount || null, evidenceRef: field(form, `evidence-${key}`) || undefined };
}

function normalizeAmount(input: string) {
  const value = toAsciiDigits(input).replace(/^−/, '-');
  return /^-?\d{1,3}(?:[٬,]\d{3})+$/.test(value) ? value.replace(/[٬,]/g, '') : value;
}

function displayAmount(amount: string | null) {
  return amount === null ? 'نامعلوم' : `${money.format(BigInt(amount))} تومان`;
}

async function requestOpening<T>(path: string, data?: object, signal?: AbortSignal): Promise<T> {
  const response = await fetch(`/api/finance/opening${path}`, {
    cache: 'no-store',
    signal,
    ...(data
      ? {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(data),
        }
      : {}),
  });
  const body = await response.json();
  if (!response.ok) {
    const detail: unknown = body?.error?.message ?? body?.message;
    if (typeof detail === 'string' && /[آ-ی]/.test(detail)) throw new Error(detail);
    if (response.status === 400) throw new Error('تاریخ، مبلغ‌های صحیح و مستندات را بررسی کنید.');
    if (response.status === 403) throw new Error('دسترسی لازم را ندارید.');
    if (response.status === 409) throw new Error('اطلاعات تغییر کرده است. پیش‌نمایش تازه بگیرید.');
    throw new Error('ارتباط با بخش افتتاحیه برقرار نشد.');
  }
  return body as T;
}
