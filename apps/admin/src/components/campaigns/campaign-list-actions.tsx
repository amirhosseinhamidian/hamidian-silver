'use client';

import { useRef, useState } from 'react';

import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLink,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import type { CampaignSummary } from '@/lib/campaigns/campaign-model';
import { ArchiveCampaign, CopyCampaignDraft } from './campaign-version-actions';
import { CampaignDraftDiscard } from './marketing-draft-discard';

export function CampaignListActions({
  campaign,
  links,
  listPath,
  listQuery,
  copyView,
  canArchive,
  canDiscard,
}: {
  campaign: Pick<CampaignSummary, 'id' | 'name' | 'revision' | 'kind'>;
  links: { label: string; href: string }[];
  listPath: string;
  listQuery: Record<string, string>;
  copyView?: 'festivals' | 'sales';
  canArchive: boolean;
  canDiscard: boolean;
}) {
  const [dialog, setDialog] = useState<'copy' | 'archive' | 'discard' | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  function dismiss() {
    setDialog(null);
    requestAnimationFrame(() => trigger.current?.focus());
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button ref={trigger} aria-label={`اقدامات ${campaign.name}`} variant="outline" size="sm">
            اقدامات
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          onCloseAutoFocus={(event) => {
            if (dialog) event.preventDefault();
          }}
        >
          {links.map(({ label, href }) => (
            <DropdownMenuLink key={label} href={href}>
              {label}
            </DropdownMenuLink>
          ))}
          {copyView && (
            <DropdownMenuItem onSelect={() => setDialog('copy')}>
              تکثیر به پیش‌نویس
            </DropdownMenuItem>
          )}
          {canArchive && (
            <DropdownMenuItem onSelect={() => setDialog('archive')}>
              بایگانی فعالیت
            </DropdownMenuItem>
          )}
          {canDiscard && (
            <DropdownMenuItem tone="danger" onSelect={() => setDialog('discard')}>
              کنارگذاری پیش‌نویس
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      {dialog === 'copy' && copyView && (
        <CopyCampaignDraft
          campaign={campaign}
          view={copyView}
          listQuery={listQuery}
          onDismiss={dismiss}
        />
      )}
      {dialog === 'archive' && <ArchiveCampaign campaign={campaign} onDismiss={dismiss} />}
      {dialog === 'discard' && (
        <CampaignDraftDiscard
          id={campaign.id}
          revision={campaign.revision}
          listPath={listPath}
          onDismiss={dismiss}
        />
      )}
    </>
  );
}
