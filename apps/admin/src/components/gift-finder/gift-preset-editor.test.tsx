import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { GiftFinderSettingsView } from './gift-finder-settings-view';

afterEach(() => vi.unstubAllGlobals());

const initial = {
  revision: 3,
  configuration: { enabled: true, options: [], priorities: [], budgetBands: [] },
  availableOptions: { recipient: [], occasion: [], category: [], style: [] },
};

const sessionCounts = {
  visits: 0,
  startedVisits: 0,
  resultVisits: 0,
  productVisits: 0,
  productViewVisits: 0,
  cartVisits: 0,
  checkoutVisits: 0,
};

it('saves a named, editable quick route and converts Persian budget input', async () => {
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

it('loads the performance tab only when the reader has access and explains a zero denominator', async () => {
  const load = vi.fn(async () =>
    Response.json({
      counts: { ...sessionCounts, views: 0, confirmedOrders: 0, emptyVisits: 0 },
      steps: [{ step: 1, viewed: 0, completed: 0 }],
      items: [],
      page: 1,
      limit: 25,
      total: 0,
    }),
  );
  vi.stubGlobal('fetch', load);
  const { rerender } = render(
    <GiftFinderSettingsView
      initial={initial}
      canWrite={false}
      canAssign={false}
      definitions={[]}
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: 'عملکرد' }));
  expect(screen.getByText(/دسترسی خواندن گزارش‌های مالی/)).toBeInTheDocument();
  expect(load).not.toHaveBeenCalled();
  rerender(
    <GiftFinderSettingsView
      initial={initial}
      canWrite={false}
      canAssign={false}
      canReadPerformance
      definitions={[]}
    />,
  );
  await waitFor(() => expect(load).toHaveBeenCalledTimes(1));
  expect(await screen.findByText(/در این بازه دادهٔ کافی ثبت نشده است/)).toBeInTheDocument();
  expect(screen.getAllByText('دادهٔ کافی نیست')).toHaveLength(2);
  expect(screen.queryByRole('list', { name: 'نشست‌ها در مسیر هدیه‌یاب' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'ذخیرهٔ تنظیمات' })).not.toBeInTheDocument();
});

it('charts comparable session counts and keeps orders in the financial figures', async () => {
  const load = vi.fn(async () =>
    Response.json({
      counts: {
        visits: 10,
        startedVisits: 8,
        resultVisits: 6,
        productVisits: 4,
        productViewVisits: 3,
        cartVisits: 4,
        checkoutVisits: 0,
        confirmedOrders: 2,
        emptyVisits: 0,
      },
      steps: [],
      items: [],
      page: 1,
      limit: 25,
      total: 0,
    }),
  );
  vi.stubGlobal('fetch', load);
  render(
    <GiftFinderSettingsView
      initial={initial}
      canWrite={false}
      canAssign={false}
      canReadPerformance
      definitions={[]}
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: 'عملکرد' }));

  const chart = await screen.findByRole('list', { name: 'نشست‌ها در مسیر هدیه‌یاب' });
  const rows = within(chart).getAllByRole('listitem');
  expect(rows).toHaveLength(7);
  expect(rows[0]).toHaveTextContent('ورود به راهنما۱۰');
  expect(rows[4]).toHaveTextContent('مشاهدهٔ محصول۳');
  expect(rows[5]).toHaveTextContent('افزودن به سبد۴');
  expect(rows[6]).toHaveTextContent('شروع تسویه۰');
  expect(rows[4].querySelector('[aria-hidden="true"] > div')).toHaveStyle({ width: '30%' });
  expect(rows[5].querySelector('[aria-hidden="true"] > div')).toHaveStyle({ width: '40%' });
  expect(rows[6].querySelector('[aria-hidden="true"] > div')).toHaveStyle({ width: '0%' });
  expect(within(chart).queryByText('خرید تأییدشده')).not.toBeInTheDocument();
  expect(screen.getByText('خرید تأییدشده')).toBeInTheDocument();
});
