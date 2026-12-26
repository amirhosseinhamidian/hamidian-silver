'use client';

import type { components } from '@hamidian/contracts';
import { useState, type FormEvent } from 'react';

import { SiteMediaField } from '@/components/site-settings/site-media-field';
import { Alert } from '@/components/ui/alert';
import { Button, ButtonLink } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input, Textarea } from '@/components/ui/form-control';
import { FormField } from '@/components/ui/form-field';
import { festivalManagementPath, salesCampaignPublicUrl } from '@/lib/campaigns/campaign-routes';

type Editor = components['schemas']['FestivalPublicPageEditorDto'];
type Draft = components['schemas']['SaveFestivalPublicPageDto'];

export function FestivalPublicPageSettings({
  id,
  initial,
  canWrite,
}: {
  id: string;
  initial: Editor;
  canWrite: boolean;
}) {
  const [saved, setSaved] = useState(initial);
  const [slug, setSlug] = useState(initial.slug);
  const [seoTitle, setSeoTitle] = useState(initial.seoTitle ?? '');
  const [seoDescription, setSeoDescription] = useState(initial.seoDescription ?? '');
  const [shareImage, setShareImage] = useState(initial.shareImage);
  const [prelaunchEnabled, setPrelaunch] = useState(initial.prelaunchEnabled);
  const [approveIndexing, setIndexing] = useState(
    initial.indexApproved && initial.canApproveIndexing,
  );
  const [confirmed, setConfirmed] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ failed: boolean; text: string } | null>(null);
  const renamed = slug !== saved.slug;
  const disabled = !canWrite || busy;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (disabled || uploading || (renamed && !confirmed)) return;
    setBusy(true);
    setMessage(null);
    const draft: Draft = {
      expectedUpdatedAt: saved.updatedAt,
      slug,
      seoTitle: seoTitle.trim() || null,
      seoDescription: seoDescription.trim() || null,
      shareImageId: shareImage?.id ?? null,
      prelaunchEnabled,
      approveIndexing,
      confirmPathChange: confirmed,
    };
    try {
      const result = await fetch(`/api/campaigns/${id}/public-page`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(draft),
      });
      if (!result.ok) {
        setMessage({
          failed: true,
          text:
            result.status === 409
              ? 'نشانی درگیر است یا تنظیمات تغییر کرده‌اند. صفحه را تازه کنید و نشانی را بررسی کنید.'
              : result.status === 400
                ? 'برای تأیید ایندکس، جشنوارهٔ تکرارشونده باید فعال، دارای متن معرفی متمایز و محصول قابل خرید باشد. نشانی و تصویر انتخاب‌شده را نیز بررسی کنید.'
                : 'ذخیرهٔ تنظیمات ممکن نشد. مجوز و اتصال را بررسی کنید.',
        });
        return;
      }
      const updated: Editor = await result.json();
      setSaved(updated);
      setSlug(updated.slug);
      setConfirmed(false);
      setIndexing(updated.indexApproved && updated.canApproveIndexing);
      setMessage({ failed: false, text: 'تنظیمات صفحهٔ عمومی ذخیره شد.' });
    } catch {
      setMessage({ failed: true, text: 'ذخیرهٔ تنظیمات ممکن نشد. دوباره تلاش کنید.' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <Card title="نشانی و زمان نمایش">
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            {saved.canRename && (
              <ButtonLink href={salesCampaignPublicUrl(saved.slug)} size="sm" variant="outline">
                باز کردن صفحهٔ عمومی
              </ButtonLink>
            )}
            {canWrite && (
              <ButtonLink
                href={festivalManagementPath(id, { step: 'links' })}
                size="sm"
                variant="outline"
              >
                ساخت لینک ردیابی
              </ButtonLink>
            )}
          </div>
          <FormField
            id="festival-public-slug"
            label="نامک عمومی"
            hint="نشانی اصلی صفحه از این نامک ساخته می‌شود."
          >
            {(props) => (
              <Input
                {...props}
                dir="ltr"
                value={slug}
                onChange={(event) => {
                  setSlug(event.currentTarget.value);
                  setConfirmed(false);
                }}
                required
                maxLength={64}
                pattern="[a-z0-9]+(?:-[a-z0-9]+)*"
                disabled={disabled || !saved.canRename}
              />
            )}
          </FormField>
          {renamed && (
            <Checkbox
              checked={confirmed}
              onChange={(event) => setConfirmed(event.currentTarget.checked)}
              label="انتقال دائمی نشانی فعلی را تأیید می‌کنم"
              description="نشانی‌های قبلی به نامک تازه منتقل می‌شوند. دوره‌های تکرارشوندهٔ همین نشانی نیز جابه‌جا می‌شوند."
            />
          )}
          <Checkbox
            checked={prelaunchEnabled}
            disabled={disabled}
            onChange={(event) => setPrelaunch(event.currentTarget.checked)}
            label="نمایش معرفی پیش از آغاز"
            description="پس از زمان‌بندی، معرفی جشنواره و ساعت آغاز در فروشگاه نمایش داده می‌شود."
          />
        </div>
      </Card>
      <Card title="جست‌وجو و اشتراک‌گذاری">
        <div className="space-y-4">
          <FormField id="festival-seo-title" label="عنوان SEO">
            {(props) => (
              <Input
                {...props}
                maxLength={150}
                placeholder={saved.defaultTitle}
                value={seoTitle}
                disabled={disabled}
                onChange={(event) => setSeoTitle(event.currentTarget.value)}
              />
            )}
          </FormField>
          <FormField id="festival-seo-description" label="توضیح SEO">
            {(props) => (
              <Textarea
                {...props}
                maxLength={320}
                placeholder={saved.defaultDescription}
                value={seoDescription}
                disabled={disabled}
                onChange={(event) => setSeoDescription(event.currentTarget.value)}
              />
            )}
          </FormField>
          <SiteMediaField
            label="تصویر اشتراک‌گذاری"
            media={shareImage}
            altText={shareImage?.altText ?? ''}
            disabled={disabled}
            onUploaded={setShareImage}
            onClear={() => setShareImage(null)}
            onPendingChange={setUploading}
            hint="در صورت انتخاب‌نشدن تصویر، تصویر جشنواره یا پیش‌فرض فروشگاه استفاده می‌شود."
          />
          <Checkbox
            checked={approveIndexing}
            disabled={disabled || !saved.canApproveIndexing}
            onChange={(event) => setIndexing(event.currentTarget.checked)}
            label="محتوا و شرایط ایندکس این نسخه را تأیید می‌کنم"
            description="ایندکس برای دورهٔ فعال و تکرارشونده با محتوای متمایز و محصولات قابل خرید در دسترس است."
          />
        </div>
      </Card>
      {canWrite && (
        <Button type="submit" disabled={busy || uploading || (renamed && !confirmed)}>
          {busy ? 'در حال ذخیره' : 'ذخیره تنظیمات صفحهٔ عمومی'}
        </Button>
      )}
      {message && <Alert tone={message.failed ? 'danger' : 'success'}>{message.text}</Alert>}
    </form>
  );
}
