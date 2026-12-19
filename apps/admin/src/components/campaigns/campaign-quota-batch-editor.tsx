'use client';

import type { components } from '@hamidian/contracts';
import { useId, useRef, useState, type FormEvent } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/form-control';
import { FormField } from '@/components/ui/form-field';
import { Select } from '@/components/ui/select';
import { campaignError } from '@/lib/campaigns/campaign-api-errors';
import { campaignIntMax } from '@/lib/campaigns/campaign-form';
import { useCampaignTaxonomy } from '@/lib/campaigns/campaign-selection';
import { formatAdminInteger, toAsciiDigits } from '@/lib/presentation/formatters';
import { CampaignProductSearch } from './campaign-product-search';

type Quota = components['schemas']['CampaignQuotaAdminDto'];
type Entry = { quota: Quota; label: string; limit: string };
type Command = Omit<components['schemas']['SaveCampaignQuotaDto'], 'requestId'>;
const shared = 'shared';
const batchLimit = 50;
const quotaKey = (quota: Quota) => `${quota.slug}/${quota.variantId ?? shared}`;

function parseLimit(value: string) {
  const raw = toAsciiDigits(value.trim());
  const limit = /^\d+$/.test(raw) ? Number(raw) : NaN;
  return Number.isSafeInteger(limit) && limit >= 1 && limit <= campaignIntMax ? limit : null;
}

export function CampaignQuotaBatchEditor({
  campaignId,
  existingOnly = false,
}: {
  campaignId: string;
  existingOnly?: boolean;
}) {
  const id = useId();
  const taxonomy = useCampaignTaxonomy();
  const [product, setProduct] = useState<Quota | null>(null);
  const [target, setTarget] = useState('');
  const [entries, setEntries] = useState<Entry[]>([]);
  const [groupLimit, setGroupLimit] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(0);
  const pending = useRef<{
    key: string;
    items: components['schemas']['SaveCampaignQuotaDto'][];
  } | null>(null);
  const productEndpoint = `/api/campaigns/${campaignId}/quota`;

  async function loadQuota(slug: string, variantId?: string): Promise<Quota> {
    const query = new URLSearchParams({ slug, ...(variantId ? { variantId } : {}) });
    const response = await fetch(`${productEndpoint}?${query}`, { cache: 'no-store' });
    if (!response.ok) throw new Error(await campaignError(response));
    return response.json();
  }

  async function chooseProduct(slug: string) {
    setProduct(null);
    setTarget('');
    setError(null);
    setSaved(0);
    setBusy(true);
    try {
      setProduct(await loadQuota(slug));
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : 'دریافت سهمیهٔ محصول ممکن نشد.');
    } finally {
      setBusy(false);
    }
  }

  const firstProductEntry = entries.find(({ quota }) => quota.slug === product?.slug);
  const mode =
    product?.mode === 'UNCONFIGURED' && firstProductEntry
      ? firstProductEntry.quota.variantId
        ? 'VARIANT'
        : 'SHARED'
      : product?.mode;
  const options = product
    ? [
        ...(mode !== 'VARIANT' ? [{ value: shared, label: 'سهمیهٔ مشترک محصول' }] : []),
        ...(mode !== 'SHARED'
          ? (product.variantOptions ?? [])
              .filter(({ active }) => active)
              .map(({ id: value, label }) => ({ value, label }))
          : []),
      ].filter(
        ({ value }) =>
          !entries.some(
            ({ quota }) => quota.slug === product.slug && (quota.variantId ?? shared) === value,
          ),
      )
    : [];

  async function addTarget() {
    const option = options.find(({ value }) => value === target);
    if (!product || !option || busy || entries.length >= batchLimit) return;
    setBusy(true);
    setError(null);
    try {
      const quota = await loadQuota(product.slug, target === shared ? undefined : target);
      if (existingOnly && quota.revision === 0) {
        setError(
          'برای این هدف سهمیه‌ای ثبت نشده است. هنگام اجرا فقط سهمیه‌های موجود قابل اصلاح‌اند.',
        );
        return;
      }
      setEntries([
        ...entries,
        { quota, label: option.label, limit: quota.limit ? String(quota.limit) : '' },
      ]);
      setTarget('');
      setSaved(0);
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : 'دریافت سهمیهٔ هدف ممکن نشد.');
    } finally {
      setBusy(false);
    }
  }

  function applyLimit() {
    const limit = parseLimit(groupLimit);
    if (limit === null) {
      setError('سقف گروهی را به‌صورت تعداد صحیح مثبت وارد کنید.');
      return;
    }
    setEntries(entries.map((entry) => ({ ...entry, limit: String(limit) })));
    setError(null);
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !entries.length) return;
    setError(null);
    setSaved(0);
    const reason = String(new FormData(event.currentTarget).get('reason') ?? '').trim();
    if (!reason) {
      setError('دلیل ثبت یا اصلاح سهمیه‌ها را وارد کنید.');
      return;
    }
    const commands: Command[] = [];
    for (const { quota, label, limit: raw } of entries) {
      const limit = parseLimit(raw);
      const committed = quota.manualSold + quota.siteSold + quota.reserved;
      if (
        limit === null ||
        limit < committed ||
        (limit > quota.limit && limit - committed > quota.sellableStock)
      ) {
        setError(
          `سقف ${quota.name} · ${label} را با توجه به فروش، رزرو و موجودی قابل فروش اصلاح کنید.`,
        );
        return;
      }
      if (limit === quota.limit) continue;
      commands.push({
        slug: quota.slug,
        ...(quota.variantId ? { variantId: quota.variantId } : {}),
        limit,
        manualSold: quota.manualSold,
        expectedRevision: quota.revision,
        reason,
      });
    }
    if (!commands.length) {
      setError('سقف هیچ ردیفی تغییر نکرده است.');
      return;
    }
    if (
      existingOnly &&
      !window.confirm(`سقف ${formatAdminInteger(commands.length)} سهمیهٔ موجود ثبت شود؟`)
    ) {
      return;
    }
    const key = JSON.stringify(commands);
    if (pending.current?.key !== key) {
      pending.current = {
        key,
        items: commands.map((command) => ({ ...command, requestId: crypto.randomUUID() })),
      };
    }
    setBusy(true);
    try {
      const response = await fetch(`/api/campaigns/${campaignId}/quotas`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items: pending.current.items }),
      });
      if (!response.ok) {
        setError(await campaignError(response));
        return;
      }
      const result = (await response.json()) as components['schemas']['CampaignQuotasResultDto'];
      const updated = new Map(result.items.map((quota) => [quotaKey(quota), quota]));
      setEntries(
        entries.map((entry) => ({
          ...entry,
          quota: updated.get(quotaKey(entry.quota)) ?? entry.quota,
        })),
      );
      pending.current = null;
      setSaved(result.items.length);
    } catch {
      setError('نتیجهٔ ثبت گروهی دریافت نشد. برای استعلام همان درخواست دوباره ذخیره کنید.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card
      title="ثبت گروهی سهمیه"
      description={
        existingOnly
          ? 'سقف سهمیه‌های ثبت‌شدهٔ محصول یا واریانت را با یک درخواست اصلاح کنید.'
          : 'چند محصول یا چند واریانت را انتخاب کنید و سقف‌های آن‌ها را با یک درخواست ثبت کنید.'
      }
    >
      <form className="space-y-4" onSubmit={(event) => void save(event)} noValidate>
        <CampaignProductSearch
          campaignId={campaignId}
          taxonomy={taxonomy.data}
          withinCampaign
          disabled={busy || entries.length >= batchLimit}
          onSelect={(slug) => void chooseProduct(slug)}
        />
        {product && (
          <div className="grid items-start gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
            <FormField id={`${id}-target`} label={`هدف سهمیهٔ ${product.name}`}>
              {(control) => (
                <Select
                  {...control}
                  options={options}
                  disabled={busy || !options.length}
                  value={target}
                  onValueChange={setTarget}
                  placeholder={
                    options.length
                      ? 'سهمیهٔ مشترک یا واریانت را انتخاب کنید'
                      : 'هدف دیگری برای افزودن وجود ندارد'
                  }
                />
              )}
            </FormField>
            <Button
              className="sm:mt-5"
              variant="outline"
              disabled={busy || !target || entries.length >= batchLimit}
              onClick={() => void addTarget()}
            >
              افزودن هدف سهمیه
            </Button>
          </div>
        )}
        {entries.length > 0 && (
          <>
            <div className="grid items-start gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
              <FormField id={`${id}-limit`} label="سقف مشترک برای ردیف‌های انتخاب‌شده">
                {(control) => (
                  <Input
                    {...control}
                    inputMode="numeric"
                    value={groupLimit}
                    disabled={busy}
                    onChange={(event) => setGroupLimit(event.currentTarget.value)}
                  />
                )}
              </FormField>
              <Button className="sm:mt-5" variant="outline" disabled={busy} onClick={applyLimit}>
                اعمال سقف در فرم
              </Button>
            </div>
            <ul aria-label="ردیف‌های سهمیه" className="space-y-2">
              {entries.map(({ quota, label, limit }) => {
                const key = quotaKey(quota);
                return (
                  <li
                    key={key}
                    className="grid items-start gap-2 rounded-md border p-3 sm:grid-cols-[minmax(0,1fr)_auto]"
                  >
                    <FormField
                      id={`${id}-${key}`}
                      label={`سقف ${quota.name} · ${label}`}
                      hint={`فروش قطعی ${formatAdminInteger(quota.siteSold)} · فروش دستی ${formatAdminInteger(quota.manualSold)} · رزرو ${formatAdminInteger(quota.reserved)} · موجودی قابل فروش ${formatAdminInteger(quota.sellableStock)}`}
                    >
                      {(control) => (
                        <Input
                          {...control}
                          inputMode="numeric"
                          value={limit}
                          disabled={busy}
                          onChange={(event) => {
                            const value = event.currentTarget.value;
                            setEntries(
                              entries.map((entry) =>
                                quotaKey(entry.quota) === key ? { ...entry, limit: value } : entry,
                              ),
                            );
                            setSaved(0);
                          }}
                        />
                      )}
                    </FormField>
                    <Button
                      className="sm:mt-5"
                      size="sm"
                      variant="ghost"
                      disabled={busy}
                      aria-label={`حذف ${quota.name} · ${label}`}
                      onClick={() =>
                        setEntries(entries.filter((entry) => quotaKey(entry.quota) !== key))
                      }
                    >
                      حذف
                    </Button>
                  </li>
                );
              })}
            </ul>
            <FormField id={`${id}-reason`} label="دلیل تغییر گروهی سهمیه" required>
              {(control) => (
                <Input {...control} name="reason" maxLength={500} required disabled={busy} />
              )}
            </FormField>
            <Button type="submit" loading={busy}>
              ذخیرهٔ گروهی سهمیه
            </Button>
          </>
        )}
        {busy && (
          <p role="status" className="text-sm">
            در حال دریافت یا ثبت سهمیه‌ها…
          </p>
        )}
        {error && <Alert tone="danger">{error}</Alert>}
        {saved > 0 && (
          <p role="status" className="text-sm">
            {formatAdminInteger(saved)} ردیف سهمیه ثبت شد.
          </p>
        )}
      </form>
    </Card>
  );
}
