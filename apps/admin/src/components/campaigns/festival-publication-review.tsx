'use client';

import type { components } from '@hamidian/contracts';
import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button, ButtonLink } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { campaignError, campaignMessage } from '@/lib/campaigns/campaign-api-errors';
import { campaignActionLabels, type CampaignDetail } from '@/lib/campaigns/campaign-model';
import { festivalManagementPath } from '@/lib/campaigns/campaign-routes';
import { useCampaignSelection } from '@/lib/campaigns/campaign-selection';
import { festivalStepHref, festivalSteps } from '@/lib/campaigns/festival-wizard';

type Gate = components['schemas']['CampaignPublicationGateDto'];
type Action = 'APPROVE' | 'SCHEDULE' | 'PUBLISH_NOW' | 'RESUME';

const statusActions: Record<CampaignDetail['status'], readonly Action[]> = {
  DRAFT: ['APPROVE'],
  APPROVED: ['SCHEDULE', 'PUBLISH_NOW'],
  SCHEDULED: ['PUBLISH_NOW'],
  PAUSED: ['RESUME'],
  ACTIVE: [],
  ENDED: [],
};

export function FestivalPublicationReview({
  campaign,
  canWrite,
  listQuery,
}: {
  campaign: CampaignDetail;
  canWrite: boolean;
  listQuery?: Record<string, string>;
}) {
  const actions = campaign.archivedAt ? [] : statusActions[campaign.status];
  if (!actions.length) return null;
  return (
    <PublicationActions
      campaign={campaign}
      canWrite={canWrite}
      actions={actions}
      listQuery={listQuery}
    />
  );
}

function PublicationActions({
  campaign,
  canWrite,
  actions,
  listQuery,
}: {
  campaign: CampaignDetail;
  canWrite: boolean;
  actions: readonly Action[];
  listQuery?: Record<string, string>;
}) {
  const router = useRouter();
  const requestIds = useRef<Partial<Record<Action, string>>>({});
  const [action, setAction] = useState(actions[0]);
  const [pending, setPending] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState('');
  const endpoint = `/api/campaigns/${campaign.id}`;
  const gate = useCampaignSelection<Gate>(`${endpoint}/publication-gate?action=${action}`);
  const stale = Boolean(gate.data && gate.data.revision !== campaign.revision);
  const canSubmit =
    canWrite && gate.data?.ready && !stale && !gate.loading && !pending && !submitted;
  const issues = gate.data?.festivalIssues ?? [
    ...(gate.data?.blockers.map((message) => ({ severity: 'BLOCKER' as const, message })) ?? []),
    ...(gate.data?.warnings.map((message) => ({ severity: 'WARNING' as const, message })) ?? []),
  ];

  async function submit() {
    if (!canSubmit) return;
    setPending(true);
    setError('');
    try {
      const response = await fetch(`${endpoint}/transitions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action,
          requestId: (requestIds.current[action] ??= crypto.randomUUID()),
          expectedRevision: campaign.revision,
        }),
      });
      if (!response.ok) {
        setError(await campaignError(response));
        gate.retry();
        return;
      }
      setSubmitted(true);
      if (campaign.status === 'DRAFT')
        router.replace(festivalManagementPath(campaign.id, { ...listQuery, step: 'review' }));
      router.refresh();
    } catch {
      setError('پاسخ ثبت وضعیت دریافت نشد. دوباره تلاش کنید.');
    } finally {
      setPending(false);
    }
  }

  return (
    <Card title="آمادگی انتشار جشنواره">
      <div className="space-y-3">
        {actions.length > 1 && (
          <fieldset className="flex flex-wrap gap-3 text-sm">
            <legend className="mb-2 font-semibold">اقدام مورد بررسی</legend>
            {actions.map((option) => (
              <label key={option} className="flex items-center gap-2">
                <input
                  type="radio"
                  name={`festival-publication-${campaign.id}`}
                  checked={action === option}
                  disabled={pending || submitted}
                  onChange={() => {
                    setAction(option);
                    setError('');
                  }}
                />
                {campaignActionLabels[option]}
              </label>
            ))}
          </fieldset>
        )}
        <div aria-live="polite" className="space-y-2" aria-busy={gate.loading}>
          {gate.loading && <p className="text-sm">در حال بررسی آمادگی انتشار…</p>}
          {gate.failed && <Alert tone="danger">بررسی آمادگی انتشار انجام نشد.</Alert>}
          {stale && (
            <Alert
              className="flex-col sm:flex-row"
              tone="warning"
              action={
                <Button variant="outline" onClick={() => router.refresh()}>
                  تازه‌کردن صفحه
                </Button>
              }
            >
              نسخهٔ جشنواره تغییر کرده است. صفحه را تازه کنید تا همان نسخه بررسی شود.
            </Alert>
          )}
          {gate.data?.ready && !stale && !gate.loading && (
            <Alert tone="success">شرایط «{campaignActionLabels[action]}» برقرار است.</Alert>
          )}
          {!stale &&
            issues.map((issue) => {
              const step =
                'step' in issue ? festivalSteps.find(({ id }) => id === issue.step) : undefined;
              return (
                <Alert
                  className="flex-col sm:flex-row"
                  key={`${step?.id}-${issue.severity}-${issue.message}`}
                  title={step?.label}
                  tone={issue.severity === 'BLOCKER' ? 'danger' : 'warning'}
                  action={
                    step && (
                      <ButtonLink
                        href={
                          campaign.status === 'DRAFT'
                            ? festivalStepHref(campaign.id, step.id, listQuery)
                            : festivalManagementPath(campaign.id, { ...listQuery, step: step.id })
                        }
                        variant="outline"
                        size="sm"
                      >
                        مشاهدهٔ {step.label}
                      </ButtonLink>
                    )
                  }
                >
                  {campaignMessage(issue.message, 'تنظیمات این بخش را بررسی کنید.')}
                </Alert>
              );
            })}
        </div>
        {error && <Alert tone="danger">{error}</Alert>}
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            disabled={gate.loading || pending || submitted}
            onClick={gate.retry}
          >
            بررسی دوباره
          </Button>
          {canWrite && (
            <Button disabled={!canSubmit} loading={pending} onClick={() => void submit()}>
              {campaignActionLabels[action]}
            </Button>
          )}
        </div>
      </div>
    </Card>
  );
}
