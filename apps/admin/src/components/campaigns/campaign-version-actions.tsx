'use client';

import type { components } from '@hamidian/contracts';
import { useRouter } from 'next/navigation';
import { useId, useRef, useState, type FormEvent } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Dialog, DialogClose, DialogContent, DialogTrigger } from '@/components/ui/dialog';
import { DualCalendarPicker } from '@/components/ui/dual-calendar-picker';
import { Input, Textarea } from '@/components/ui/form-control';
import { FormField } from '@/components/ui/form-field';
import { campaignError, campaignMessage } from '@/lib/campaigns/campaign-api-errors';
import { campaignDateError } from '@/lib/campaigns/campaign-form';
import {
  campaignActionLabels,
  isCampaignId,
  type CampaignAction,
  type CampaignDetail,
  type CampaignSummary,
} from '@/lib/campaigns/campaign-model';
import { campaignsPath } from '@/lib/campaigns/campaign-routes';

type Preview = components['schemas']['CampaignLiveEditPreviewDto'];
type Gate = components['schemas']['CampaignPublicationGateDto'];
type GateAction = Extract<CampaignAction, 'APPROVE' | 'SCHEDULE' | 'PUBLISH_NOW' | 'RESUME'>;
type LiveInput = components['schemas']['CampaignLiveEditDto'];

export const campaignTextLabels = { name: 'نام', goal: 'هدف', message: 'توضیحات یا پیام' };

async function submitCommand(path: string, method: 'POST' | 'PATCH', body: object) {
  const response = await fetch(path, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error(await campaignError(response));
  return response;
}

export function LiveCampaignEdit({ campaign }: { campaign: CampaignDetail }) {
  const router = useRouter();
  const formId = useId();
  const request = useRef<{ key: string; id: string } | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [values, setValues] = useState<LiveInput>({
    expectedRevision: campaign.revision,
    name: campaign.name,
    goal: campaign.goal,
    message: campaign.message,
  });
  const [preview, setPreview] = useState<Preview | null>(null);
  const [reason, setReason] = useState('');
  const endpoint = `/api/campaigns/${campaign.id}/live-edit`;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      if (!preview) {
        const response = await submitCommand(`${endpoint}/preview`, 'POST', values);
        setPreview((await response.json()) as Preview);
      } else {
        const key = JSON.stringify([preview.previewFingerprint, reason.trim()]);
        if (request.current?.key !== key) request.current = { key, id: crypto.randomUUID() };
        await submitCommand(endpoint, 'PATCH', {
          ...values,
          previewFingerprint: preview.previewFingerprint,
          reason: reason.trim(),
          requestId: request.current.id,
        });
        setOpen(false);
        router.refresh();
      }
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'عملیات انجام نشد.');
    } finally {
      setBusy(false);
    }
  }

  const isFestival = campaign.kind === 'FESTIVAL';
  const required = (field: 'name' | 'goal' | 'message') =>
    field === 'name' || (!campaign.marketing && (field !== 'goal' || !isFestival));
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (busy) return;
        setOpen(next);
        if (!next) {
          setPreview(null);
          setError('');
        }
      }}
    >
      <DialogTrigger asChild>
        <Button variant="outline">ویرایش فعالیت فعال</Button>
      </DialogTrigger>
      <DialogContent
        title="ویرایش فعالیت فعال"
        aria-label="ویرایش فعالیت فعال"
        description="نام، هدف و پیام را بازبینی و نسخهٔ جدید را منتشر کنید."
        hideClose={busy}
        footer={
          <>
            <DialogClose asChild>
              <Button disabled={busy} variant="ghost">
                انصراف
              </Button>
            </DialogClose>
            {preview && (
              <Button
                variant="outline"
                disabled={busy}
                onClick={() => {
                  setPreview(null);
                  setError('');
                }}
              >
                بازگشت به ویرایش
              </Button>
            )}
            <Button
              form={formId}
              type="submit"
              loading={busy}
              disabled={Boolean(preview) && !reason.trim()}
            >
              {preview ? 'تأیید و انتشار تغییرات' : 'پیش‌نمایش تغییرات'}
            </Button>
          </>
        }
      >
        <form id={formId} className="space-y-3" onSubmit={(event) => void submit(event)}>
          {error && <Alert tone="danger">{error}</Alert>}
          {preview ? (
            <>
              <CampaignTextChanges changes={preview.changes} />
              <FormField id={`${formId}-reason`} label="دلیل انتشار تغییرات" required>
                {(field) => (
                  <Textarea
                    {...field}
                    required
                    maxLength={500}
                    value={reason}
                    onChange={(event) => setReason(event.target.value)}
                    disabled={busy}
                  />
                )}
              </FormField>
            </>
          ) : (
            (['name', 'goal', 'message'] as const).map((field) => (
              <FormField
                key={field}
                id={`${formId}-${field}`}
                label={
                  isFestival && field === 'name' ? 'نام داخلی جشنواره' : campaignTextLabels[field]
                }
                required={required(field)}
              >
                {(props) => {
                  const Control = field === 'name' ? Input : Textarea;
                  return (
                    <Control
                      {...props}
                      required={required(field)}
                      maxLength={field === 'name' ? 150 : 500}
                      value={values[field]}
                      onChange={(event) => setValues({ ...values, [field]: event.target.value })}
                      disabled={busy}
                    />
                  );
                }}
              </FormField>
            ))
          )}
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function CampaignTextChanges({ changes }: { changes: Preview['changes'] }) {
  return (
    <ul className="space-y-2">
      {changes.map(({ field, before, after }) => (
        <li
          key={field}
          className="space-y-1 rounded border border-[var(--admin-color-border)] p-2 text-sm [overflow-wrap:anywhere]"
        >
          <strong>{campaignTextLabels[field]}</strong>
          <div className="grid gap-2 sm:grid-cols-2">
            <p>
              <span className="font-medium">قبل </span>
              {before || 'خالی'}
            </p>
            <p>
              <span className="font-medium">بعد </span>
              {after || 'خالی'}
            </p>
          </div>
        </li>
      ))}
    </ul>
  );
}

export function CopyCampaignDraft({
  campaign,
  view,
  listQuery,
  onDismiss,
}: {
  campaign: Pick<CampaignSummary, 'id' | 'revision'>;
  view: 'festivals' | 'sales';
  listQuery?: Record<string, string>;
  onDismiss?: () => void;
}) {
  const router = useRouter();
  const formId = useId();
  const request = useRef<{ key: string; id: string } | null>(null);
  const [open, setOpen] = useState(Boolean(onDismiss));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const data = new FormData(event.currentTarget);
    const startsTehran = String(data.get('startsTehran') ?? '');
    const endsTehran = String(data.get('endsTehran') ?? '');
    const invalid = campaignDateError(startsTehran, endsTehran);
    if (invalid) {
      setError(invalid.message);
      return;
    }
    const key = JSON.stringify([startsTehran, endsTehran]);
    if (request.current?.key !== key) request.current = { key, id: crypto.randomUUID() };
    setBusy(true);
    setError('');
    try {
      const response = await submitCommand(`/api/campaigns/${campaign.id}/copy`, 'POST', {
        startsTehran,
        endsTehran,
        expectedRevision: campaign.revision,
        requestId: request.current.id,
      });
      const { id } = (await response.json()) as { id: string };
      if (!isCampaignId(id)) throw new Error('شناسهٔ پیش‌نویس تازه دریافت نشد.');
      setOpen(false);
      onDismiss?.();
      router.push(
        campaignsPath(view, { ...listQuery, id, step: view === 'festivals' ? 'basics' : 'review' }),
      );
      router.refresh();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'تکثیر فعالیت انجام نشد.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!busy) {
          setOpen(next);
          setError('');
          if (!next) onDismiss?.();
        }
      }}
    >
      {!onDismiss && (
        <DialogTrigger asChild>
          <Button variant="outline">تکثیر به پیش‌نویس</Button>
        </DialogTrigger>
      )}
      <DialogContent
        title="تکثیر به پیش‌نویس"
        aria-label="تکثیر به پیش‌نویس"
        description="زمان تازه را انتخاب کنید. اگر قانون مبدأ کد تخفیف دارد، برای پیش‌نویس تازه یک قانون و کد جدید ثبت کنید."
        hideClose={busy}
        footer={
          <>
            <DialogClose asChild>
              <Button disabled={busy} variant="ghost">
                انصراف
              </Button>
            </DialogClose>
            <Button form={formId} type="submit" loading={busy}>
              ساخت پیش‌نویس
            </Button>
          </>
        }
      >
        <form id={formId} onSubmit={(event) => void submit(event)} className="space-y-3">
          {error && <Alert tone="danger">{error}</Alert>}
          <DualCalendarPicker label="زمان آغاز نسخهٔ تازه" name="startsTehran" required />
          <DualCalendarPicker label="زمان پایان نسخهٔ تازه" name="endsTehran" required />
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function ArchiveCampaign({
  campaign,
  onDismiss,
}: {
  campaign: Pick<CampaignSummary, 'id' | 'name' | 'revision' | 'kind'>;
  onDismiss: () => void;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const requestId = useRef<string>(null);

  async function archive() {
    if (busy) return;
    requestId.current ??= crypto.randomUUID();
    setBusy(true);
    setError('');
    try {
      await submitCommand(`/api/campaigns/${campaign.id}/transitions`, 'POST', {
        action: 'ARCHIVE',
        expectedRevision: campaign.revision,
        requestId: requestId.current,
      });
      onDismiss();
      router.refresh();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'بایگانی فعالیت انجام نشد.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) onDismiss();
      }}
    >
      <DialogContent
        title="بایگانی فعالیت"
        aria-label="بایگانی فعالیت"
        hideClose={busy}
        description={
          campaign.kind === 'FESTIVAL'
            ? `«${campaign.name}» بایگانی می‌شود و لندینگ این دوره از فروشگاه خارج می‌شود. تاریخچه برای مراجعه باقی می‌ماند.`
            : `«${campaign.name}» بایگانی می‌شود. جزئیات و تاریخچه برای مراجعه باقی می‌مانند.`
        }
        footer={
          <>
            <DialogClose asChild>
              <Button variant="ghost" disabled={busy}>
                انصراف
              </Button>
            </DialogClose>
            <Button variant="danger" loading={busy} onClick={() => void archive()}>
              تأیید بایگانی
            </Button>
          </>
        }
      >
        {error && <Alert tone="danger">{error}</Alert>}
      </DialogContent>
    </Dialog>
  );
}

export function CampaignPublicationGate({ id, action }: { id: string; action: GateAction }) {
  const [gate, setGate] = useState<Gate | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function check() {
    setBusy(true);
    setGate(null);
    setError('');
    try {
      const response = await fetch(`/api/campaigns/${id}/publication-gate?action=${action}`, {
        cache: 'no-store',
      });
      if (!response.ok) throw new Error(await campaignError(response));
      setGate((await response.json()) as Gate);
    } catch {
      setError('بررسی آمادگی انجام نشد. دوباره تلاش کنید.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-2">
      <Button variant="outline" loading={busy} onClick={() => void check()}>
        بررسی آمادگی {campaignActionLabels[action]}
      </Button>
      {error && <Alert tone="danger">{error}</Alert>}
      {gate && (
        <>
          {gate.ready && <Alert tone="success">شرایط این اقدام برقرار است.</Alert>}
          {gate.blockers.map((message) => (
            <Alert key={message} tone="danger">
              {campaignMessage(message, 'شرایط انتشار را بررسی کنید.')}
            </Alert>
          ))}
          {gate.warnings.map((message) => (
            <Alert key={message} tone="warning">
              {campaignMessage(message, 'محدودیت‌های پیشنهاد را بررسی کنید.')}
            </Alert>
          ))}
        </>
      )}
    </div>
  );
}
