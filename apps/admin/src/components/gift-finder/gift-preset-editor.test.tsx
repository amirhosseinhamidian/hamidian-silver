import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { GiftFinderSettingsView } from './gift-finder-settings-view';

afterEach(() => vi.unstubAllGlobals());

it('saves a named, editable quick route and converts Persian budget input', async () => {
  const initial = {
    revision: 3,
    configuration: { enabled: true, options: [], priorities: [], budgetBands: [] },
    availableOptions: { recipient: [], occasion: [], category: [], style: [] },
  };
  const save = vi.fn(async (_url: string, request: RequestInit) => {
    const configuration = {
      ...initial.configuration,
      presets: JSON.parse(String(request.body)).presets,
    };
    return Response.json({ ...initial, configuration, revision: 4 });
  });
  vi.stubGlobal('fetch', save);
  render(<GiftFinderSettingsView initial={initial} canWrite canAssign={false} definitions={[]} />);
  fireEvent.click(screen.getByRole('button', { name: 'مسیرهای سریع' }));
  fireEvent.click(screen.getByRole('button', { name: 'افزودن مسیر' }));
  fireEvent.change(screen.getByRole('textbox', { name: 'عنوان مسیر' }), {
    target: { value: 'هدیهٔ اقتصادی' },
  });
  fireEvent.change(screen.getByRole('textbox', { name: 'شناسهٔ لینک' }), {
    target: { value: 'economical' },
  });
  fireEvent.change(screen.getByLabelText('حداقل بودجه (تومان)'), { target: { value: '۶۰۰٬۰۰۰' } });
  fireEvent.change(screen.getByLabelText('حداکثر بودجه (تومان)'), { target: { value: '۹۰۰٬۰۰۰' } });
  fireEvent.click(screen.getByLabelText('نمایش مسیر در فروشگاه'));
  fireEvent.click(screen.getByRole('button', { name: 'ذخیرهٔ تنظیمات' }));

  await waitFor(() => expect(screen.getByText('تنظیمات ذخیره شد.')).toBeInTheDocument());
  expect(JSON.parse(String(save.mock.calls[0][1].body))).toMatchObject({
    expectedRevision: 3,
    presets: [
      {
        slug: 'economical',
        title: 'هدیهٔ اقتصادی',
        enabled: true,
        order: 0,
        minToman: 600_000,
        maxToman: 900_000,
      },
    ],
  });
});
