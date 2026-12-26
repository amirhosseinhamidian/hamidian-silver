import { act, fireEvent, render, screen, within } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import type { Select } from '@/components/ui/select';
import { FestivalDesigner } from './festival-designer';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: () => undefined }) }));
// The shared Select's dropdown behavior is covered in ui-primitives.test.tsx.
vi.mock('@/components/ui/select', () => ({
  Select: ({
    value,
    defaultValue,
    disabled,
    onValueChange,
    options,
    'aria-label': ariaLabel,
  }: ComponentProps<typeof Select>) => (
    <select
      aria-label={ariaLabel}
      value={value}
      defaultValue={defaultValue}
      disabled={disabled}
      onChange={(event) => onValueChange?.(event.currentTarget.value)}
    >
      {options.map((option) => (
        <option key={option.value} value={option.value} disabled={option.disabled}>
          {option.label}
        </option>
      ))}
    </select>
  ),
}));
vi.mock('@/lib/campaigns/campaign-selection', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/campaigns/campaign-selection')>()),
  useCampaignTaxonomy: () => ({ data: { categories: [], brands: [] } }),
}));

afterEach(() => vi.unstubAllGlobals());

it('adds, reorders and removes sections while preserving the complete product list', async () => {
  const save = vi.fn<typeof fetch>().mockResolvedValue(Response.json({}));
  vi.stubGlobal('fetch', save);
  render(
    <FestivalDesigner
      campaignId="festival"
      editable
      view="sections"
      editor={{
        revision: 3,
        design: null,
        history: [],
        media: [],
        presets: [
          {
            name: 'پیش‌فرض',
            theme: {
              background: '#18121e',
              surface: '#222230',
              foreground: '#fefefe',
              accent: '#ecacd5',
              decoration: 'NONE',
              motion: 'STILL',
            },
          },
        ],
      }}
    />,
  );

  fireEvent.click(screen.getByRole('button', { name: 'کتابخانهٔ بخش‌ها' }));
  fireEvent.click(await screen.findByRole('button', { name: 'افزودن مزیت‌های جشنواره' }));
  const sections = within(screen.getByLabelText('ترتیب بخش‌های جشنواره'));
  const settings = within(screen.getByRole('region', { name: 'تنظیمات بخش' }));
  fireEvent.change(settings.getByLabelText('توضیح بخش'), { target: { value: 'راهنمای جشنواره' } });
  fireEvent.click(settings.getByLabelText('استفاده از پس‌زمینهٔ دوم تم'));
  fireEvent.click(sections.getByRole('button', { name: 'بردن مزیت‌های جشنواره به بالا' }));
  fireEvent.click(settings.getByRole('button', { name: 'تکثیر بخش' }));
  fireEvent.change(settings.getByRole('textbox', { name: 'عنوان بخش' }), {
    target: { value: 'مزیت دوم' },
  });
  fireEvent.click(settings.getByRole('checkbox', { name: 'نمایش بخش در فروشگاه' }));
  expect(screen.queryByRole('button', { name: 'انتخاب مزیت دوم در پیش‌نمایش' })).toBeNull();
  fireEvent.click(sections.getByRole('button', { name: 'انتخاب زمان باقی‌مانده' }));
  fireEvent.click(settings.getByRole('button', { name: 'حذف بخش' }));
  fireEvent.click(await screen.findByRole('button', { name: 'تأیید حذف بخش' }));
  fireEvent.click(sections.getByRole('button', { name: 'انتخاب همهٔ محصولات' }));
  expect(settings.getByRole('checkbox', { name: 'نمایش بخش در فروشگاه' })).toBeDisabled();
  expect(settings.queryByRole('button', { name: 'حذف بخش' })).toBeNull();

  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'ذخیرهٔ نسخهٔ طرح' }));
  });

  expect(save).toHaveBeenCalledTimes(1);
  const design = JSON.parse(String(save.mock.calls[0][1]?.body));
  expect(design).toMatchObject({
    sections: [
      { id: 'hero', kind: 'HERO' },
      { id: 'intro', kind: 'INTRO' },
      {
        id: expect.any(String),
        kind: 'HIGHLIGHTS',
        title: 'مزیت‌های جشنواره',
        description: 'راهنمای جشنواره',
        highlighted: true,
      },
      {
        id: expect.any(String),
        kind: 'HIGHLIGHTS',
        title: 'مزیت دوم',
        enabled: false,
        description: 'راهنمای جشنواره',
      },
      { id: 'products', kind: 'PRODUCTS', enabled: true },
    ],
  });
  expect(design.sections[2].id).not.toBe(design.sections[3].id);
});
