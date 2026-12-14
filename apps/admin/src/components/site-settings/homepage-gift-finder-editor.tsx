'use client';

import Link from 'next/link';
import { SiteMediaField } from '@/components/site-settings/site-media-field';
import { Card } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input, Textarea } from '@/components/ui/form-control';
import { FormField } from '@/components/ui/form-field';
import type { AdminHomepageGiftFinder } from '@/lib/site-settings/site-settings-model';

const textFields = [
  { field: 'eyebrow', label: 'عنوان کوچک', maxLength: 80, required: false },
  { field: 'title', label: 'عنوان اصلی راهنمای هدیه', maxLength: 120, required: true },
  { field: 'actionLabel', label: 'متن دکمهٔ راهنمای هدیه', maxLength: 60, required: true },
  { field: 'note', label: 'متن زیر دکمهٔ راهنمای هدیه', maxLength: 100, required: false },
] as const;

export function HomepageGiftFinderEditor({
  intro,
  disabled,
  onChange,
  onUploadChange,
}: Readonly<{
  intro: AdminHomepageGiftFinder;
  disabled: boolean;
  onChange: (patch: Partial<AdminHomepageGiftFinder>) => void;
  onUploadChange: (uploading: boolean) => void;
}>) {
  return (
    <Card title="معرفی راهنمای انتخاب هدیه در صفحهٔ اصلی">
      <div className="space-y-4">
        <Checkbox
          id="homepage-gift-enabled"
          label="نمایش راهنمای هدیه در صفحهٔ اصلی"
          checked={intro.enabled}
          disabled={disabled}
          onChange={(event) => onChange({ enabled: event.currentTarget.checked })}
        />
        <div className="grid gap-3 md:grid-cols-2">
          {textFields.map(({ field, label, maxLength, required }) => (
            <FormField key={field} id={`homepage-gift-${field}`} label={label} required={required}>
              {(props) => (
                <Input
                  {...props}
                  disabled={disabled}
                  value={intro[field] ?? ''}
                  maxLength={maxLength}
                  onChange={(event) => onChange({ [field]: event.currentTarget.value })}
                />
              )}
            </FormField>
          ))}
          <div className="md:col-span-2">
            <FormField id="homepage-gift-description" label="توضیح راهنمای هدیه" required>
              {(props) => (
                <Textarea
                  {...props}
                  disabled={disabled}
                  value={intro.description}
                  maxLength={240}
                  onChange={(event) => onChange({ description: event.currentTarget.value })}
                />
              )}
            </FormField>
          </div>
        </div>
        <div className="grid gap-5 md:grid-cols-2">
          <SiteMediaField
            label="تصویر دسکتاپ راهنمای هدیه"
            media={intro.desktopMedia}
            altText={intro.title}
            disabled={disabled}
            hint="تصویر افقی بدون نوشته انتخاب کنید. اگر هیچ تصویری تعیین نشود، فروشگاه تصویر پیش‌فرض را نشان می‌دهد."
            onUploaded={(desktopMedia) =>
              onChange({ desktopMedia, desktopMediaId: desktopMedia.id })
            }
            onClear={() => onChange({ desktopMedia: null, desktopMediaId: null })}
            onPendingChange={onUploadChange}
          />
          <SiteMediaField
            label="تصویر موبایل راهنمای هدیه"
            media={intro.mobileMedia}
            altText={intro.title}
            disabled={disabled}
            hint="در صورت خالی بودن، تصویر دسکتاپ برای موبایل استفاده می‌شود."
            onUploaded={(mobileMedia) => onChange({ mobileMedia, mobileMediaId: mobileMedia.id })}
            onClear={() => onChange({ mobileMedia: null, mobileMediaId: null })}
            onPendingChange={onUploadChange}
          />
        </div>
        <Link
          href="/gift-finder"
          className="inline-flex text-sm font-medium underline underline-offset-4"
        >
          تنظیم کارت‌های مسیر سریع
        </Link>
      </div>
    </Card>
  );
}
