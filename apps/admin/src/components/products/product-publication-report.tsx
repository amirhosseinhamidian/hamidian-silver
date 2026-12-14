'use client';

import type { MouseEvent } from 'react';
import { Alert } from '@/components/ui/alert';
import { formatAdminInteger } from '@/lib/presentation/formatters';
import {
  publicationTarget,
  type PublicationIssue,
  type PublicationQuality,
} from '@/lib/catalog/product-publication';

export function ProductPublicationReport({
  quality,
  active = false,
  existing = false,
  editHref,
}: Readonly<{
  quality: PublicationQuality;
  active?: boolean;
  existing?: boolean;
  editHref?: string;
}>) {
  const warnings = active ? [...quality.blockers, ...quality.warnings] : quality.warnings;

  function openField(
    event: MouseEvent<HTMLAnchorElement>,
    id: string | undefined,
    issue: PublicationIssue,
  ) {
    if (editHref || !id) return;
    const fallback =
      issue.target === 'variant-price' && !existing
        ? 'product-sale-price'
        : issue.variantId
          ? 'product-publication-variants'
          : issue.target === 'attribute'
            ? 'product-publication-attributes'
            : id;
    const field =
      document.getElementById(id) ??
      document.getElementById(fallback) ??
      (issue.target === 'gift' ? document.getElementById('product-publication-attributes') : null);
    if (!field) return;
    event.preventDefault();
    let parent = field.closest('details');
    while (parent) {
      parent.open = true;
      parent = parent.parentElement?.closest('details') ?? null;
    }
    field.scrollIntoView?.({ block: 'center' });
    (field.matches('input, button, select, textarea, [tabindex]')
      ? field
      : field.querySelector<HTMLElement>('input, select, button, textarea')
    )?.focus({ preventScroll: true });
  }

  function issues(items: readonly PublicationIssue[]) {
    return (
      <ul className="list-disc space-y-1.5 ps-4">
        {items.map((issue) => {
          const id = publicationTarget(issue, existing);
          const fallback =
            issue.target === 'attribute' && editHref ? 'product-publication-attributes' : id;
          return (
            <li key={issue.code}>
              <a
                className="underline underline-offset-2"
                href={`${editHref ?? ''}#${fallback ?? 'product-publication-variants'}`}
                onClick={(event) => openField(event, id, issue)}
              >
                {issue.message}
              </a>
            </li>
          );
        })}
      </ul>
    );
  }

  return (
    <div className="space-y-3">
      <div>
        <p className="font-semibold">
          <bdi>{formatAdminInteger(quality.percent)}٪</bdi> تکمیل
        </p>
        <p className="mt-1 text-xs text-[var(--admin-color-muted)]">
          {formatAdminInteger(quality.completed)} مورد از {formatAdminInteger(quality.total)} شرط
          لازم
        </p>
        <progress
          aria-label="درصد تکمیل شرایط انتشار"
          className="mt-2 h-2 w-full accent-[var(--admin-color-primary)]"
          max={100}
          value={quality.percent}
        />
      </div>
      {!active && quality.blockers.length ? (
        <Alert tone="danger" title="موارد لازم برای انتشار">
          {issues(quality.blockers)}
        </Alert>
      ) : null}
      {warnings.length ? (
        <Alert tone="warning" title={active ? 'موارد نیازمند بازبینی' : 'هشدارهای هدیه‌یاب'}>
          {issues(warnings)}
        </Alert>
      ) : null}
      {!quality.blockers.length ? <p className="text-sm">شرایط الزامی انتشار کامل است.</p> : null}
    </div>
  );
}
