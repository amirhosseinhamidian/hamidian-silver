'use client';

import type { components } from '@hamidian/contracts';
import { useRouter } from 'next/navigation';
import { useId, useState, type FormEvent } from 'react';

import { SiteMediaField } from '@/components/site-settings/site-media-field';
import { Alert } from '@/components/ui/alert';
import { Button, ButtonLink } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input, Textarea } from '@/components/ui/form-control';
import { FormField } from '@/components/ui/form-field';
import { campaignError } from '@/lib/campaigns/campaign-api-errors';
import type { CampaignDetail } from '@/lib/campaigns/campaign-model';
import { salesCampaignPublicUrl } from '@/lib/campaigns/campaign-routes';
import { formatAdminDateTime } from '@/lib/presentation/formatters';

type Editor = components['schemas']['SalesCampaignPageEditorDto'];

export function SalesCampaignPageEditor({
  campaign,
  editor,
  canWrite,
}: {
  campaign: CampaignDetail;
  editor: Editor;
  canWrite: boolean;
}) {
  const router = useRouter();
  const id = useId();
  const [enabled, setEnabled] = useState(Boolean(editor.page));
  const [title, setTitle] = useState(editor.page?.title ?? campaign.name);
  const [story, setStory] = useState(editor.page?.story ?? '');
  const [slug, setSlug] = useState(editor.page?.slug ?? campaign.slug);
  const [banner, setBanner] = useState(editor.page?.banner ?? null);
  const [showCountdown, setShowCountdown] = useState(editor.page?.showCountdown ?? false);
  const [pending, setPending] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const editable = canWrite && campaign.status === 'DRAFT';
  const visibility = campaign.status === 'ACTIVE' && Boolean(editor.page);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || uploading || !editable) return;
    setError('');
    const path = slug.trim();
    if (enabled && (!title.trim() || !story.trim() || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(path))) {
      setError(
        'عنوان و توضیح را وارد کنید. نشانی فقط از حروف کوچک لاتین، عدد و خط تیره تشکیل می‌شود.',
      );
      return;
    }
    if (!enabled && editor.page && !window.confirm('تنظیمات ذخیره‌شدهٔ صفحهٔ عمومی حذف شوند؟'))
      return;
    setPending(true);
    try {
      const response = await fetch(`/api/campaigns/${campaign.id}/sales-page`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          expectedRevision: editor.revision,
          page: enabled
            ? {
                slug: path,
                title: title.trim(),
                story: story.trim(),
                showCountdown,
                bannerMediaId: banner?.id ?? null,
              }
            : null,
        }),
      });
      if (!response.ok) throw new Error(await campaignError(response));
      router.refresh();
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : 'ذخیرهٔ صفحه ممکن نشد.');
    } finally {
      setPending(false);
    }
  }

  return (
    <Card
      title="صفحهٔ عمومی پیشنهاد"
      id="sales-page"
      className="scroll-mt-24"
      action={
        visibility &&
        editor.page && (
          <ButtonLink
            href={salesCampaignPublicUrl(editor.page.slug)}
            target="_blank"
            rel="noopener noreferrer"
            variant="outline"
          >
            بازکردن صفحه در فروشگاه
          </ButtonLink>
        )
      }
    >
      <form className="space-y-4" onSubmit={(event) => void save(event)}>
        {editable && (
          <Checkbox
            label="صفحهٔ عمومی کاتالوگ داشته باشد"
            checked={enabled}
            disabled={pending || uploading}
            onChange={(event) => setEnabled(event.currentTarget.checked)}
          />
        )}
        {!enabled && !editable && (
          <p className="text-sm">برای این پیشنهاد صفحهٔ عمومی ثبت نشده است.</p>
        )}
        {enabled && editable && (
          <fieldset disabled={pending} className="grid min-w-0 gap-4 sm:grid-cols-2">
            <FormField id={`${id}-title`} label="عنوان عمومی" required>
              {(control) => (
                <Input
                  {...control}
                  value={title}
                  onChange={(event) => setTitle(event.currentTarget.value)}
                  maxLength={150}
                  required
                />
              )}
            </FormField>
            <FormField
              id={`${id}-slug`}
              label="بخش پایانی نشانی"
              required
              hint="مسیر صفحه در فروشگاه با ‎/campaigns/‎ شروع می‌شود."
            >
              {(control) => (
                <Input
                  {...control}
                  value={slug}
                  onChange={(event) => setSlug(event.currentTarget.value)}
                  maxLength={64}
                  dir="ltr"
                  required
                />
              )}
            </FormField>
            <FormField id={`${id}-story`} label="توضیح صفحه" className="sm:col-span-2" required>
              {(control) => (
                <Textarea
                  {...control}
                  value={story}
                  onChange={(event) => setStory(event.currentTarget.value)}
                  maxLength={3000}
                  required
                />
              )}
            </FormField>
            <SiteMediaField
              label="تصویر بنر صفحه"
              media={banner}
              altText={title.slice(0, 150)}
              disabled={pending}
              onUploaded={setBanner}
              onClear={() => setBanner(null)}
              onPendingChange={setUploading}
            />
            <Checkbox
              label="نمایش شمارش معکوس تا پایان پیشنهاد"
              checked={showCountdown}
              onChange={(event) => setShowCountdown(event.currentTarget.checked)}
            />
          </fieldset>
        )}
        {enabled && (
          <div className="space-y-2 rounded-md border border-[var(--admin-color-border)] p-3 [overflow-wrap:anywhere]">
            <h3 className="text-sm font-bold">
              {editable ? 'پیش‌نمایش سربرگ صفحه' : 'صفحهٔ ذخیره‌شده'}
            </h3>
            <p className="font-semibold">{title}</p>
            <p className="whitespace-pre-line text-sm">{story}</p>
            <p className="text-sm" dir="ltr">
              /campaigns/{slug}
            </p>
            {showCountdown && (
              <p className="text-sm">شمارش معکوس تا {formatAdminDateTime(campaign.endsAt)}</p>
            )}
          </div>
        )}
        {error && <Alert tone="danger">{error}</Alert>}
        {editable && (enabled || editor.page) && (
          <Button type="submit" loading={pending} disabled={uploading}>
            ذخیرهٔ تنظیمات صفحهٔ عمومی
          </Button>
        )}
      </form>
    </Card>
  );
}
