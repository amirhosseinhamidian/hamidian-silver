'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, type MouseEvent } from 'react';

import { ButtonLink } from '@/components/ui/button';
import {
  salesOfferStep,
  salesOfferStepHref,
  salesOfferSteps,
  type SalesOfferStep,
} from '@/lib/campaigns/sales-offer-wizard';

function resumeKey(accountId: string, id: string) {
  return `hamidian:sales-offer-step:${accountId}:${id}`;
}

export function SalesOfferDraftLink({
  accountId,
  id,
  name,
  listQuery,
}: {
  accountId: string;
  id: string;
  name: string;
  listQuery?: Record<string, string>;
}) {
  const router = useRouter();
  function resume(event: MouseEvent<HTMLAnchorElement>) {
    if (event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    try {
      const step = salesOfferStep(window.localStorage.getItem(resumeKey(accountId, id)));
      if (!step) return;
      event.preventDefault();
      router.push(salesOfferStepHref(id, step, listQuery));
    } catch {
      // The direct draft link is available when storage is disabled.
    }
  }
  return (
    <Link
      href={salesOfferStepHref(id, undefined, listQuery)}
      onClick={resume}
      className="font-semibold underline-offset-4 [overflow-wrap:anywhere] hover:underline"
    >
      {name}
    </Link>
  );
}

export function SalesOfferWizardNavigation({
  accountId,
  id,
  step,
  listQuery,
  festivalId,
}: {
  accountId: string;
  id?: string;
  step: SalesOfferStep;
  listQuery?: Record<string, string>;
  festivalId?: string;
}) {
  const index = salesOfferSteps.findIndex((entry) => entry.id === step);
  useEffect(() => {
    if (!id) return;
    try {
      window.localStorage.setItem(resumeKey(accountId, id), step);
    } catch {
      // Bookmarked step links work without browser storage.
    }
  }, [accountId, id, step]);

  const previous = salesOfferSteps[index - 1];
  const next = salesOfferSteps[index + 1];
  return (
    <div className="space-y-3">
      <nav aria-label="مراحل پیشنهاد فروش">
        <ol className="grid grid-cols-2 gap-2 sm:grid-cols-3 2xl:grid-cols-6">
          {salesOfferSteps.map(({ id: key, label }) => (
            <li key={key} className="min-w-0">
              {id ? (
                <ButtonLink
                  href={salesOfferStepHref(id, key, listQuery, festivalId)}
                  size="sm"
                  variant={step === key ? 'secondary' : 'outline'}
                  className="h-full w-full text-center"
                  aria-current={step === key ? 'step' : undefined}
                >
                  {label}
                </ButtonLink>
              ) : (
                <span
                  aria-current={step === key ? 'step' : undefined}
                  aria-disabled={step !== key || undefined}
                  className={`flex h-full items-center justify-center rounded-md border p-2 text-center text-xs ${step === key ? 'border-[var(--admin-color-primary)] font-bold' : 'text-[var(--admin-color-muted)]'}`}
                >
                  {label}
                </span>
              )}
            </li>
          ))}
        </ol>
      </nav>
      {id && (previous || next) && (
        <div className="flex flex-wrap gap-2">
          {previous && (
            <ButtonLink
              variant="outline"
              size="sm"
              href={salesOfferStepHref(id, previous.id, listQuery, festivalId)}
            >
              مرحلهٔ قبل
            </ButtonLink>
          )}
          {next && index >= 3 && (
            <ButtonLink
              variant="outline"
              size="sm"
              href={salesOfferStepHref(id, next.id, listQuery, festivalId)}
            >
              مرحلهٔ بعد
            </ButtonLink>
          )}
        </div>
      )}
    </div>
  );
}
