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

  const sectionType = screen.getByLabelText('نوع بخش تازه');
  const highlightOption = within(sectionType).getByRole<HTMLOptionElement>('option', {
    name: 'مزیت‌های جشنواره',
  });
  fireEvent.change(sectionType, { target: { value: highlightOption.value } });
  fireEvent.click(screen.getByText('افزودن بخش').closest('button')!);
  const sections = within(screen.getByLabelText('ترتیب بخش‌های جشنواره'));
  const highlights = within(sections.getByLabelText('مزیت‌های جشنواره').closest('li')!);
  fireEvent.change(highlights.getByLabelText('توضیح بخش'), {
    target: { value: 'راهنمای جشنواره' },
  });
  fireEvent.click(highlights.getByLabelText('استفاده از پس‌زمینهٔ دوم تم'));
  fireEvent.click(highlights.getByLabelText('بردن مزیت‌های جشنواره به بالا'));
  fireEvent.click(sections.getByLabelText('حذف بخش زمان باقی‌مانده'));
  expect(sections.getByLabelText('همهٔ محصولات')).toBeDisabled();

  await act(async () => {
    fireEvent.click(screen.getByText('ذخیرهٔ نسخهٔ طرح').closest('button')!);
  });

  expect(save).toHaveBeenCalledTimes(1);
  expect(JSON.parse(String(save.mock.calls[0][1]?.body))).toMatchObject({
    sections: [
      { kind: 'HERO' },
      { kind: 'INTRO' },
      { kind: 'HIGHLIGHTS', description: 'راهنمای جشنواره', highlighted: true },
      { kind: 'PRODUCTS', enabled: true },
    ],
  });
});
