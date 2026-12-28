'use client';

import type { components } from '@hamidian/contracts';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { AttachmentFilePicker } from '@/components/finance/attachment-file-picker';
import { financeDocumentSelection } from '@/components/finance/attachment-types';
import {
  FinanceAccountPicker,
  requestFinanceAccount,
  type AccountOption,
} from '@/components/finance-accounts/finance-account-picker';
import { Button } from '@/components/ui/button';
import { DualCalendarPicker } from '@/components/ui/dual-calendar-picker';
import { Input, Textarea } from '@/components/ui/form-control';
import { FormField } from '@/components/ui/form-field';
import { MoneyInput } from '@/components/ui/money-input';
import { Select } from '@/components/ui/select';
import { FinanceRequestError, requestFinanceResource } from '@/lib/finance/resource-client';
import { fundAssetLabels, fundsEndpoint, parseFundDecimal } from './finance-fund-form';
import {
  exactAmount,
  holding,
  scaled,
  unit,
  unscale,
  type Asset,
  type Fund,
  type MovementKind,
} from './fund-movement-display';
import type { FundMovementAccess } from './fund-movement-actions';

const allAssets = Object.entries(fundAssetLabels).map(([value]) => ({
  value,
  label: unit(value as Asset),
}));
type FundsPage = components['schemas']['FinanceFundsPageDto'];

export function FundMovementForm({
  fund,
  kind,
  access,
  onSaved,
}: {
  fund: Fund;
  kind: MovementKind;
  access: FundMovementAccess;
  onSaved: () => void;
}) {
  const id = useId();
  const occupied = fund.positions
    .filter((row) => scaled(row.quantity) > BigInt(0))
    .map(({ asset }) => ({
      value: asset,
      label: unit(asset),
    }));
  const [asset, setAsset] = useState<Asset>(
    kind === 'DEPOSIT' ? 'TOMAN' : (occupied[0]?.value ?? 'TOMAN'),
  );
  const [target, setTarget] = useState<Asset>();
  const [destination, setDestination] = useState<Fund>();
  const [fundPage, setFundPage] = useState(1);
  const [funds, setFunds] = useState<FundsPage>();
  const [fundError, setFundError] = useState(false);
  const [accountId, setAccountId] = useState('');
  const [accounts, setAccounts] = useState<AccountOption[]>([]);
  const [accountError, setAccountError] = useState(false);
  const [quantity, setQuantity] = useState('');
  const [targetQuantity, setTargetQuantity] = useState('');
  const [fee, setFee] = useState('');
  const [feeAsset, setFeeAsset] = useState<Asset>();
  const [purchase, setPurchase] = useState('');
  const [dollarRate, setDollarRate] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [saving, setSaving] = useState(false);
  const [retry, setRetry] = useState(false);
  const [error, setError] = useState('');
  const request = useRef<FormData>(null);
  const pending = useRef(false);
  const isDeposit = kind === 'DEPOSIT';
  const isWithdrawal = kind === 'WITHDRAW';
  const isConversion = kind === 'CONVERT';
  const isTransfer = kind === 'TRANSFER';
  const hasAccount = access.canSelectAccount && (isDeposit || (isWithdrawal && asset === 'TOMAN'));
  const chargedAsset = feeAsset ?? asset;

  useEffect(() => {
    if (!isTransfer) return;
    const controller = new AbortController();
    void requestFinanceResource<FundsPage>(fundsEndpoint + '?page=' + fundPage, {
      signal: controller.signal,
    })
      .then((data) => {
        setFunds(data);
        setFundError(false);
      })
      .catch(() => {
        if (!controller.signal.aborted) setFundError(true);
      });
    return () => controller.abort();
  }, [isTransfer, fundPage]);

  useEffect(() => {
    if (!hasAccount) return;
    const controller = new AbortController();
    void requestFinanceAccount<AccountOption[]>('/options', { signal: controller.signal })
      .then((data) => {
        setAccounts(data);
        setAccountError(false);
      })
      .catch(() => {
        if (!controller.signal.aborted) setAccountError(true);
      });
    return () => controller.abort();
  }, [hasAccount]);

  const sourceUnits = scaled(holding(fund, asset));
  const quantityUnits = scaled(parseFundDecimal(quantity));
  const targetUnits = scaled(parseFundDecimal(targetQuantity));
  const feeUnits = isConversion ? scaled(parseFundDecimal(fee)) : BigInt(0);
  const sourceAfter = sourceUnits - quantityUnits - (chargedAsset === asset ? feeUnits : BigInt(0));
  const destinationAsset = isTransfer ? asset : target;
  const projectedFund = isTransfer ? destination : fund;
  const targetAfter =
    destinationAsset && projectedFund
      ? scaled(holding(projectedFund, destinationAsset)) +
        (isTransfer ? quantityUnits : targetUnits) -
        (isConversion && chargedAsset === destinationAsset ? feeUnits : BigInt(0))
      : null;
  const feeOutside = feeUnits > BigInt(0) && chargedAsset !== asset && chargedAsset !== target;
  const balanced =
    (isDeposit || sourceAfter >= BigInt(0)) &&
    (targetAfter === null || targetAfter >= BigInt(0)) &&
    (!feeOutside || scaled(holding(fund, chargedAsset)) >= feeUnits);
  const rate =
    isConversion && quantityUnits > BigInt(0) && targetUnits > BigInt(0)
      ? (quantityUnits * BigInt(1_000_000) + targetUnits / BigInt(2)) / targetUnits
      : null;
  const knownPurchase = parseFundDecimal(purchase);
  const enteredRate = parseFundDecimal(dollarRate);
  const dollarsCost = enteredRate
    ? (scaled(enteredRate) * quantityUnits + BigInt(500_000_000_000)) / BigInt(1_000_000_000_000)
    : null;
  const depositCost =
    asset === 'TOMAN'
      ? unscale(quantityUnits)
      : asset === 'USD'
        ? (dollarsCost?.toString() ?? null)
        : knownPurchase;

  function prepareRequest(form: FormData) {
    const value = (name: string) => String(form.get(name) ?? '').trim();
    const amount = parseFundDecimal(quantity);
    const received = parseFundDecimal(targetQuantity);
    const feeAmount = parseFundDecimal(fee);
    const requestedPurchase = value('purchaseToman');
    const requestedRate = value('usdRateToman');
    const purchaseToman = parseFundDecimal(requestedPurchase);
    const usdRateToman = parseFundDecimal(requestedRate);
    if (
      !amount ||
      !value('day') ||
      !balanced ||
      (isWithdrawal && !value('reason')) ||
      (isConversion &&
        (!target || !received || target === asset || Boolean(fee.trim() && !feeAmount))) ||
      (isTransfer && !destination) ||
      (requestedPurchase && !purchaseToman) ||
      (requestedRate && !usdRateToman)
    ) {
      setError('تاریخ، مقدار، فیلدهای ضروری و ماندهٔ دارایی را بررسی کنید.');
      return;
    }
    const payload = {
      kind,
      asset,
      quantity: amount,
      day: value('day'),
      targetFundId: isTransfer ? destination?.id : undefined,
      targetAsset: isConversion ? target : undefined,
      targetQuantity: isConversion ? received : undefined,
      feeQuantity: isConversion ? feeAmount : undefined,
      feeAsset: isConversion && feeAmount ? chargedAsset : undefined,
      purchaseToman: isDeposit && asset !== 'TOMAN' && asset !== 'USD' ? purchaseToman : undefined,
      usdRateToman: isDeposit && asset === 'USD' ? usdRateToman : undefined,
      reason: isWithdrawal ? value('reason') : undefined,
      destination: isWithdrawal ? value('destination') : undefined,
      note: value('note'),
      accountId: hasAccount ? accountId : undefined,
    };
    if (
      files.length > financeDocumentSelection.maxFiles ||
      files.some((file) => file.size > financeDocumentSelection.maxBytes)
    ) {
      setError('حداکثر پنج پیوستِ تا پنج مگابایت می‌توانید بارگذاری کنید.');
      return;
    }
    const send = new FormData();
    send.set('id', crypto.randomUUID());
    for (const [name, entry] of Object.entries(payload)) if (entry) send.set(name, entry);
    if (access.canWriteDocuments) for (const file of files) send.append('files', file);
    return send;
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending.current) return;
    const send = request.current ?? prepareRequest(new FormData(event.currentTarget));
    if (!send) return;
    request.current = send;
    pending.current = true;
    setSaving(true);
    setError('');
    try {
      await requestFinanceResource(`${fundsEndpoint}/${fund.id}/movements`, {
        method: 'POST',
        body: send,
      });
      request.current = null;
      setFiles([]);
      setRetry(false);
      onSaved();
    } catch (issue) {
      const rejected =
        issue instanceof FinanceRequestError &&
        [400, 401, 403, 404, 409, 413].includes(issue.status);
      if (rejected) request.current = null;
      setRetry(!rejected);
      if (issue instanceof FinanceRequestError && issue.status === 409) {
        setError(
          'مانده، تاریخ حرکت، وضعیت صندوق یا دوره تغییر کرده است. اطلاعات را دوباره بررسی کنید.',
        );
      } else setError(issue instanceof Error ? issue.message : 'ثبت گردش انجام نشد.');
    } finally {
      pending.current = false;
      setSaving(false);
    }
  }

  const availableFunds = funds?.rows ?? [];
  const choices = [
    ...availableFunds,
    ...(destination && !availableFunds.some(({ id }) => id === destination.id)
      ? [destination]
      : []),
  ].filter(({ id }) => id !== fund.id);
  return (
    <form onSubmit={save} className="space-y-4">
      <dl className="grid gap-2 rounded-lg bg-[var(--admin-color-surface-subtle)] p-3 text-sm sm:grid-cols-2">
        <div>
          <dt>صندوق</dt>
          <dd className="font-bold">{fund.name}</dd>
        </div>
        <div>
          <dt>ارزش روز فعلی</dt>
          <dd className="font-bold">
            {fund.valueToman === null ? 'نامشخص' : exactAmount(fund.valueToman, 'تومان')}
          </dd>
        </div>
      </dl>
      <fieldset disabled={saving || retry} className="space-y-4">
        {isTransfer && (
          <div className="space-y-1">
            <FormField
              id={id + '-fund'}
              label="صندوق مقصد"
              required
              error={fundError ? 'خواندن صندوق‌های مقصد ممکن نشد.' : undefined}
            >
              {(control) => (
                <Select
                  {...control}
                  value={destination?.id ?? ''}
                  disabled={saving}
                  onValueChange={(value) => setDestination(choices.find(({ id }) => id === value))}
                  options={choices.map(({ id, name }) => ({ value: id, label: name }))}
                />
              )}
            </FormField>
            {funds && funds.total > funds.limit && (
              <div className="flex gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={fundPage <= 1}
                  onClick={() => setFundPage(fundPage - 1)}
                >
                  صندوق‌های قبلی
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={fundPage * funds.limit >= funds.total}
                  onClick={() => setFundPage(fundPage + 1)}
                >
                  صندوق‌های بعدی
                </Button>
              </div>
            )}
          </div>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          <FormField id={id + '-asset'} label="دارایی" required>
            {(control) => (
              <Select
                {...control}
                value={asset}
                disabled={saving}
                options={isDeposit ? allAssets : occupied}
                onValueChange={(value) => {
                  setAsset(value as Asset);
                  setQuantity('');
                  setFeeAsset(undefined);
                  if (target === value) {
                    setTarget(undefined);
                    setTargetQuantity('');
                  }
                }}
              />
            )}
          </FormField>
          <FormField
            id={id + '-quantity'}
            label={isConversion ? 'مقدار مبدأ' : 'مقدار واقعی'}
            required
            hint={
              !isDeposit
                ? 'ماندهٔ موجود: ' + exactAmount(holding(fund, asset), unit(asset))
                : unit(asset)
            }
          >
            {(control) => (
              <QuantityInput {...control} asset={asset} value={quantity} change={setQuantity} />
            )}
          </FormField>
        </div>
        {isConversion && (
          <>
            <div className="grid gap-3 sm:grid-cols-2">
              <FormField id={id + '-target'} label="دارایی مقصد" required>
                {(control) => (
                  <Select
                    {...control}
                    value={target ?? ''}
                    disabled={saving}
                    options={allAssets.filter(({ value }) => value !== asset)}
                    onValueChange={(value) => {
                      setTarget(value as Asset);
                      setTargetQuantity('');
                    }}
                  />
                )}
              </FormField>
              {target && (
                <FormField
                  id={id + '-received'}
                  label="مقدار واقعی دریافتی"
                  required
                  hint={'ماندهٔ مقصد: ' + exactAmount(holding(fund, target), unit(target))}
                >
                  {(control) => (
                    <QuantityInput
                      {...control}
                      asset={target}
                      value={targetQuantity}
                      change={setTargetQuantity}
                    />
                  )}
                </FormField>
              )}
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <FormField id={id + '-fee'} label="مقدار کارمزد (اختیاری)">
                {(control) => (
                  <QuantityInput
                    {...control}
                    asset={chargedAsset}
                    value={fee}
                    change={setFee}
                    required={false}
                  />
                )}
              </FormField>
              {fee && (
                <FormField id={id + '-fee-asset'} label="دارایی کارمزد">
                  {(control) => (
                    <Select
                      {...control}
                      value={chargedAsset}
                      disabled={saving}
                      onValueChange={(value) => {
                        setFeeAsset(value as Asset);
                      }}
                      options={allAssets.filter(
                        ({ value }) =>
                          value === asset ||
                          value === target ||
                          occupied.some((choice) => choice.value === value),
                      )}
                    />
                  )}
                </FormField>
              )}
            </div>
          </>
        )}
        {isDeposit && asset === 'USD' && (
          <FormField
            id={id + '-usd-rate'}
            label="نرخ واقعی خرید هر دلار به تومان"
            hint="اگر نرخ واقعی در دسترس نیست، خالی بگذارید."
          >
            {(control) => (
              <Input
                {...control}
                name="usdRateToman"
                inputMode="decimal"
                maxLength={22}
                value={dollarRate}
                onChange={(event) => setDollarRate(event.currentTarget.value)}
              />
            )}
          </FormField>
        )}
        {isDeposit && asset !== 'USD' && asset !== 'TOMAN' && (
          <FormField
            id={id + '-purchase'}
            label="بهای واقعی خرید به تومان"
            hint="اگر بهای خرید در دسترس نیست، خالی بگذارید."
          >
            {(control) => (
              <MoneyInput
                {...control}
                name="purchaseToman"
                wholeToman
                value={purchase}
                onChange={(event) => setPurchase(event.currentTarget.value)}
              />
            )}
          </FormField>
        )}
        <DualCalendarPicker name="day" kind="date" label="تاریخ واقعی گردش" required />
        {hasAccount && (
          <>
            <FinanceAccountPicker
              accounts={accounts}
              disabled={saving}
              value={accountId}
              onChange={setAccountId}
              onAccountAdded={
                access.canManageAccounts
                  ? (account) => setAccounts((items) => [...items, account])
                  : undefined
              }
            />
            {accountError && <p role="status">خواندن حساب‌های فعال ممکن نشد.</p>}
          </>
        )}
        {isWithdrawal && (
          <>
            <FormField id={id + '-reason'} label="علت برداشت" required>
              {(control) => (
                <Textarea {...control} name="reason" maxLength={500} rows={2} required />
              )}
            </FormField>
            <FormField id={id + '-destination'} label="مقصد برداشت (اختیاری)">
              {(control) => <Input {...control} name="destination" maxLength={150} />}
            </FormField>
          </>
        )}
        <FormField id={id + '-note'} label="توضیحات (اختیاری)">
          {(control) => <Textarea {...control} name="note" maxLength={500} rows={2} />}
        </FormField>
        {access.canWriteDocuments && (
          <AttachmentFilePicker
            label="رسید و مستندات (اختیاری)"
            {...financeDocumentSelection}
            files={files}
            onFilesChange={setFiles}
            disabled={saving || retry}
          />
        )}
      </fieldset>
      {quantityUnits > BigInt(0) && (
        <section
          aria-label="خلاصهٔ گردش"
          className="space-y-1 rounded-lg bg-[var(--admin-color-surface-subtle)] p-3 text-sm"
        >
          {isDeposit && (
            <>
              <p>
                موجودی پس از واریز: {exactAmount(unscale(sourceUnits + quantityUnits), unit(asset))}
              </p>
              <p>
                بهای واقعی واریز:{' '}
                {depositCost === null ? 'نامشخص' : exactAmount(depositCost, 'تومان')}
              </p>
            </>
          )}
          {!isDeposit && balanced && (
            <p>ماندهٔ مبدأ پس از ثبت: {exactAmount(unscale(sourceAfter), unit(asset))}</p>
          )}
          {destinationAsset && targetAfter !== null && targetAfter >= BigInt(0) && (
            <p>
              ماندهٔ مقصد پس از ثبت: {exactAmount(unscale(targetAfter), unit(destinationAsset))}
            </p>
          )}
          {rate !== null && target && (
            <p>
              نرخ واقعی معامله: {exactAmount(unscale(rate), unit(asset))} به ازای یک {unit(target)}
            </p>
          )}
          {feeUnits > BigInt(0) && (
            <p>کارمزد: {exactAmount(unscale(feeUnits), unit(chargedAsset))}</p>
          )}
          {!balanced && <p role="alert">مقدار گردش و کارمزد از ماندهٔ قابل استفاده بیشتر است.</p>}
        </section>
      )}
      {error && (
        <p role="alert" className="text-sm text-[var(--admin-color-danger)]">
          {error}
        </p>
      )}
      {retry && (
        <p role="status" className="text-sm">
          برای بررسی نتیجه، همان درخواست را دوباره ارسال کنید.
        </p>
      )}
      <Button type="submit" disabled={saving || (!retry && !balanced)}>
        {saving ? 'در حال ثبت…' : 'تأیید ثبت گردش'}
      </Button>
    </form>
  );
}

function QuantityInput({
  asset,
  value,
  change,
  required = true,
  ...control
}: {
  id: string;
  asset: Asset;
  value: string;
  change: (value: string) => void;
  required?: boolean;
}) {
  const props = {
    ...control,
    value,
    required,
    maxLength: 24,
    onChange: (event: React.ChangeEvent<HTMLInputElement>) => change(event.currentTarget.value),
  };
  return asset === 'TOMAN' ? (
    <MoneyInput {...props} wholeToman />
  ) : (
    <Input {...props} inputMode="decimal" />
  );
}
