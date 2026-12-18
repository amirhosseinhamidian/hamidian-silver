import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import type { createAdminApiClient } from '@/lib/auth/server-api';
import type { CampaignDetail } from '@/lib/campaigns/campaign-model';
import {
  festivalStep,
  festivalStepHref,
  suggestedFestivalSlug,
} from '@/lib/campaigns/festival-wizard';
import { CampaignEditor } from './campaign-editor';
import { CampaignLandingEditor } from './campaign-landing-editor';
import { CampaignPromotionEditor } from './campaign-promotion-editor';
import { FestivalWizard } from './festival-wizard';
import { FestivalDraftGuard } from './festival-draft-guard';
import { FestivalDraftLink, FestivalWizardNavigation } from './festival-wizard-navigation';
import { MarketingCampaignEditor } from './marketing-campaign-editor';

const router = vi.hoisted(() => ({ refresh: vi.fn(), replace: vi.fn(), push: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router }));
vi.mock('@/lib/campaigns/campaign-selection', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/campaigns/campaign-selection')>()),
  useCampaignTaxonomy: () => ({ data: { categories: [], brands: [] } }),
}));
vi.mock('@/components/ui/dual-calendar-picker', () => ({
  DualCalendarPicker: ({
    label,
    name,
    defaultValue,
    required,
    error,
  }: {
    label: string;
    name?: string;
    defaultValue?: string;
    required?: boolean;
    error?: string;
  }) => (
    <label>
      {label}
      <input
        name={name}
        defaultValue={defaultValue}
        required={required}
        aria-invalid={error ? true : undefined}
        data-calendar-field={name}
      />
    </label>
  ),
}));

const id = '4138cb94-849a-482f-8724-a58b890a9a4f';
const campaign: CampaignDetail = {
  id,
  ownerId: 'account',
  revision: 7,
  kind: 'FESTIVAL',
  status: 'DRAFT',
  name: 'جشنوارهٔ جمعه',
  slug: 'black-friday',
  archivedAt: null,
  startsAt: '2026-11-26T08:00:00.000Z',
  endsAt: '2026-11-27T08:00:00.000Z',
  startsTehran: '1405/09/05 11:30',
  endsTehran: '1405/09/06 11:30',
  productSlugs: ['silver-ring'],
  categorySlugs: ['silver'],
  plannedChannelCostToman: null,
  audience: 'ALL_CUSTOMERS',
  budget: {
    discountBudgetToman: 500_000,
    committedDiscountToman: 0,
    remainingDiscountToman: 500_000,
    usedOrders: 0,
    remainingUses: null,
    blockers: [],
    warnings: [],
  },
  goal: 'فروش نقره',
  ctaPath: '/products',
  ctaLabel: 'خرید',
  media: { id: 'media', altText: 'نقره', url: null, mimeType: 'image/png' },
  history: [],
  channel: 'festival',
  trackingId: 'festival-test',
  trackingLabel: 'festival-test',
  allProducts: false,
  budgetToman: 500_000,
  message: 'نقرهٔ جشنواره',
  bannerEnabled: true,
  bannerPriority: 20,
  historyPage: 1,
  hasMoreHistory: false,
};

afterEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

it.each([
  ['ACTIVE', 'RECURRING', '/campaigns/black-friday'],
  ['ACTIVE', 'TEMPORARY', '/products'],
  ['ENDED', 'RECURRING', '/products'],
] as const)(
  'opens tracking from a %s %s festival with a public destination',
  async (status, seoMode, path) => {
    const GET = vi.fn(async () => ({ data: { landing: { slug: campaign.slug, seoMode } } }));
    const client = { GET } as unknown as ReturnType<typeof createAdminApiClient>;
    render(
      await FestivalWizard({
        campaign: { ...campaign, status },
        client,
        accountId: 'account',
        step: 'links',
        canWrite: true,
        canReadOperations: false,
        canReadFinance: false,
      }),
    );
    expect(screen.getByRole('link', { name: 'لینک ردیابی' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(screen.getByText(path)).toBeInTheDocument();
    expect(screen.getByLabelText('کانال', { exact: false })).toHaveValue('');
    expect(GET).toHaveBeenCalledExactlyOnceWith(
      '/api/v1/campaigns/{id}/landing',
      expect.objectContaining({ params: { path: { id } } }),
    );
  },
);

it('starts with the basic fields and opens product selection after an automatically named draft is saved', async () => {
  const save = vi.fn(async (_path: string, _request: RequestInit) => Response.json({ id }));
  vi.stubGlobal('fetch', save);
  render(<CampaignEditor view="basics" />);
  expect(screen.queryByText('محدودهٔ محصول')).toBeNull();
  expect(screen.queryByLabelText('سقف کل بودجه (تومان)')).toBeNull();
  fireEvent.change(screen.getByLabelText('نام جشنواره', { exact: false }), {
    target: { value: campaign.name },
  });
  fireEvent.change(screen.getByLabelText('هدف', { exact: false }), {
    target: { value: campaign.goal },
  });
  fireEvent.change(screen.getByLabelText('زمان آغاز'), {
    target: { value: campaign.startsTehran },
  });
  const saveButton = screen.getByRole('button', { name: 'ذخیره و انتخاب محصولات' });
  fireEvent.change(screen.getByLabelText('زمان پایان'), {
    target: { value: campaign.startsTehran },
  });
  fireEvent.click(saveButton);
  expect(save).not.toHaveBeenCalled();
  expect(screen.getByLabelText('زمان پایان')).toHaveAttribute('aria-invalid', 'true');
  fireEvent.change(screen.getByLabelText('زمان پایان'), { target: { value: campaign.endsTehran } });
  fireEvent.click(saveButton);

  await waitFor(() =>
    expect(router.replace).toHaveBeenCalledWith(festivalStepHref(id, 'products')),
  );
  expect(JSON.parse(String(save.mock.calls[0][1].body))).toMatchObject({
    kind: 'FESTIVAL',
    slug: expect.stringMatching(/^festival-[a-f0-9]{8}$/),
    message: campaign.name,
    allProducts: true,
    budgetToman: 0,
  });
  expect(suggestedFestivalSlug('Black Friday 2026', 'abcd1234')).toBe('black-friday-2026-abcd1234');
});

it('saves the public identity with the draft and keeps the editor on the same step when requested', async () => {
  const save = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ id }));
  vi.stubGlobal('fetch', save);
  render(
    <FestivalDraftGuard>
      <CampaignEditor view="basics" festivalWizard />
    </FestivalDraftGuard>,
  );
  fireEvent.change(screen.getByRole('textbox', { name: /نام داخلی جشنواره/ }), {
    target: { value: 'نام داخلی' },
  });
  fireEvent.change(screen.getByLabelText('زمان آغاز'), {
    target: { value: campaign.startsTehran },
  });
  fireEvent.change(screen.getByLabelText('زمان پایان'), { target: { value: campaign.endsTehran } });
  fireEvent.click(screen.getByRole('button', { name: 'ذخیره و ادامه' }));
  expect(save).not.toHaveBeenCalled();
  await waitFor(() => expect(screen.getByRole('textbox', { name: /عنوان عمومی/ })).toHaveFocus());
  fireEvent.change(screen.getByRole('textbox', { name: /عنوان عمومی/ }), {
    target: { value: 'عنوان فروشگاه' },
  });
  fireEvent.change(screen.getByRole('textbox', { name: /توضیح عمومی/ }), {
    target: { value: 'توضیح فروشگاه' },
  });
  fireEvent.change(screen.getByRole('textbox', { name: 'بخش پایانی نشانی' }), {
    target: { value: 't25-festival' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'ذخیرهٔ پیش‌نویس' }));
  await waitFor(() => expect(router.replace).toHaveBeenCalledWith(festivalStepHref(id, 'basics')));
  expect(JSON.parse(String(save.mock.calls[0][1]?.body))).toMatchObject({
    name: 'نام داخلی',
    goal: '',
    slug: 't25-festival',
    festivalPage: {
      title: 'عنوان فروشگاه',
      story: 'توضیح فروشگاه',
      slug: 't25-festival',
      seoMode: 'TEMPORARY',
    },
  });
  const unload = new Event('beforeunload', { cancelable: true });
  expect(window.dispatchEvent(unload)).toBe(true);
});

it('marks the missing coupon limit and submits fractional percentages without rounding', async () => {
  const save = vi.fn(async (_path: string, _request: RequestInit) => Response.json({}));
  vi.stubGlobal('fetch', save);
  render(<CampaignPromotionEditor id={id} rule={null} editable allowPercentageOverrides={false} />);
  fireEvent.change(screen.getByLabelText('درصد تخفیف', { exact: false }), {
    target: { value: '۱۲٫۵' },
  });
  fireEvent.change(screen.getByLabelText('سقف مبلغ هر سفارش (تومان)', { exact: false }), {
    target: { value: '۱۰۰۰۰' },
  });
  fireEvent.change(screen.getByLabelText('کد تخفیف'), { target: { value: 'sale12' } });
  const submit = screen.getByRole('button', { name: /ذخیره.*قانون/ });
  fireEvent.click(submit);
  expect(save).not.toHaveBeenCalled();
  expect(screen.getByLabelText('سقف تعداد استفاده')).toHaveAttribute('aria-invalid', 'true');
  fireEvent.change(screen.getByLabelText('سقف تعداد استفاده'), { target: { value: '۲' } });
  fireEvent.click(submit);
  await waitFor(() => expect(save).toHaveBeenCalledOnce());
  expect(JSON.parse(String(save.mock.calls[0][1].body))).toMatchObject({
    value: 1250,
    maxDiscountBps: 2000,
    maxUses: 2,
    couponCode: 'SALE12',
  });
});

it('retains the chosen V2 scope and sends optional limits independently', async () => {
  const save = vi.fn(async (_path: string, _request: RequestInit) => Response.json({}));
  vi.stubGlobal('fetch', save);
  render(
    <CampaignPromotionEditor
      id={id}
      editable
      allowFixedPrice
      allowPercentageOverrides={false}
      rule={{
        kind: 'PERCENT',
        value: 1_000,
        minSubtotalToman: 0,
        maxDiscountToman: 8_000,
        maxDiscountBps: 2_000,
        priority: 1,
        bundleProductSlugs: [],
        couponCode: 'T08-SALE',
        expectedVersion: 1,
        v2Policy: { scopeMode: 'FIXED' },
      }}
    />,
  );
  expect(screen.getByRole('combobox', { name: 'دامنهٔ محصولات' })).toHaveTextContent(
    'ثابت بر اساس محصولات فعلی',
  );
  fireEvent.click(screen.getByRole('checkbox', { name: 'اعمال سقف بودجهٔ کمپین' }));
  fireEvent.click(screen.getByRole('checkbox', { name: 'اعمال سقف مبلغ هر سفارش' }));
  const credit = screen.getByRole('checkbox', { name: /^امکان مصرف اعتبار کیف پول/ });
  const reward = screen.getByRole('checkbox', { name: /^محاسبهٔ پاداش خرید باشگاه/ });
  expect(credit).toBeChecked();
  expect(reward).toBeChecked();
  fireEvent.click(credit);
  fireEvent.click(reward);
  fireEvent.change(screen.getByLabelText('سقف استفادهٔ هر مشتری'), { target: { value: '۳' } });
  expect(screen.getByRole('combobox', { name: 'روش اعمال پیشنهاد' })).toHaveTextContent(
    'با کد تخفیف',
  );
  expect(screen.getByRole('textbox', { name: 'کد تخفیف' })).toHaveValue('T08-SALE');
  fireEvent.click(screen.getByRole('button', { name: /ذخیره.*قانون/ }));
  await waitFor(() => expect(save).toHaveBeenCalledOnce());
  expect(JSON.parse(String(save.mock.calls[0][1].body))).toMatchObject({
    couponCode: 'T08-SALE',
    maxUses: null,
    v2Policy: {
      scopeMode: 'FIXED',
      limitBudget: false,
      limitOrderAmount: false,
      limitOrderPercent: true,
      allowWalletCredit: false,
      allowPurchaseReward: false,
      maxUsesPerCustomer: 3,
      refreshFixedScope: false,
    },
  });
});

it('saves a standalone offer and opens its discount step with the list filters', async () => {
  const save = vi.fn(async (_path: string, _request: RequestInit) => Response.json({ id }));
  vi.stubGlobal('fetch', save);
  render(<CampaignEditor createKind="SALES" listQuery={{ view: 'sales', status: 'DRAFT' }} />);

  expect(screen.queryByLabelText('کانال', { exact: false })).toBeNull();
  expect(screen.queryByText('تنظیمات نمایش کمپین')).toBeNull();
  fireEvent.change(screen.getByLabelText('نام پیشنهاد', { exact: false }), {
    target: { value: 'پیشنهاد نقره' },
  });
  fireEvent.change(screen.getByLabelText('هدف', { exact: false }), {
    target: { value: campaign.goal },
  });
  fireEvent.change(screen.getByLabelText('زمان آغاز'), {
    target: { value: campaign.startsTehran },
  });
  fireEvent.change(screen.getByLabelText('زمان پایان'), { target: { value: campaign.endsTehran } });
  fireEvent.change(screen.getByLabelText('سقف بودجهٔ تخفیف (تومان)', { exact: false }), {
    target: { value: '۵۰۰۰۰' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'ذخیرهٔ پیش‌نویس' }));

  await waitFor(() =>
    expect(router.replace).toHaveBeenCalledWith(
      `/campaigns/sales?status=DRAFT&id=${id}&step=promotion`,
    ),
  );
  const [path, request] = save.mock.calls[0];
  expect(path).toBe('/api/campaigns');
  const body = JSON.parse(String(request.body));
  expect(body).toMatchObject({
    managementPurpose: 'SALES',
    bannerEnabled: false,
    bannerPriority: 0,
    budgetToman: 50_000,
  });
  expect(body).not.toHaveProperty('trackingId');
  expect(body).not.toHaveProperty('kind');
});

it('keeps the saved scope, schedule and placement settings when the budget step is saved', async () => {
  const save = vi.fn(async (_path: string, _request: RequestInit) => Response.json({ id }));
  vi.stubGlobal('fetch', save);
  render(<CampaignEditor campaign={campaign} view="promotion" />);
  fireEvent.change(screen.getByLabelText('سقف کل بودجه (تومان)', { exact: false }), {
    target: { value: '۸۰۰۰۰۰' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'ذخیرهٔ پیش‌نویس' }));

  await waitFor(() => expect(router.refresh).toHaveBeenCalled());
  const [path, request] = save.mock.calls[0];
  expect(path).toBe(`/api/campaigns/${id}`);
  expect(JSON.parse(String(request.body))).toMatchObject({
    expectedRevision: 7,
    budgetToman: 800_000,
    startsTehran: campaign.startsTehran,
    endsTehran: campaign.endsTehran,
    productSlugs: campaign.productSlugs,
    categorySlugs: campaign.categorySlugs,
    bannerEnabled: true,
    bannerPriority: 20,
    message: campaign.message,
    ctaPath: campaign.ctaPath,
    ctaLabel: campaign.ctaLabel,
    mediaId: campaign.media?.id,
  });
});

it('creates a marketing draft with a destination and a separate advertising budget', async () => {
  const save = vi.fn(async (_path: string, _request: RequestInit) => Response.json({ id }));
  vi.stubGlobal('fetch', save);
  render(<MarketingCampaignEditor />);

  fireEvent.change(screen.getByLabelText('نام کمپین', { exact: false }), {
    target: { value: 'تبلیغ نقره' },
  });
  fireEvent.change(screen.getByLabelText('هدف تجاری', { exact: false }), {
    target: { value: 'معرفی فروشگاه' },
  });
  fireEvent.change(screen.getByLabelText('توضیحات', { exact: false }), {
    target: { value: 'معرفی محصولات تازه' },
  });
  fireEvent.change(screen.getByLabelText('زمان آغاز'), {
    target: { value: campaign.startsTehran },
  });
  fireEvent.change(screen.getByLabelText('زمان پایان'), { target: { value: campaign.endsTehran } });
  fireEvent.change(
    screen.getByLabelText('بودجهٔ برنامه‌ریزی‌شدهٔ تبلیغات (تومان)', { exact: false }),
    { target: { value: '۲۰۰۰۰' } },
  );
  fireEvent.click(screen.getByRole('button', { name: 'ذخیرهٔ پیش‌نویس' }));

  await waitFor(() => expect(router.replace).toHaveBeenCalledWith(`/campaigns/marketing?id=${id}`));
  const [path, request] = save.mock.calls[0];
  expect(path).toBe('/api/campaigns');
  expect(JSON.parse(String(request.body))).toMatchObject({
    kind: 'MARKETING',
    activityVersion: 2,
    channel: 'instagram',
    budgetToman: 20_000,
    bannerEnabled: false,
    marketing: {
      destinationPath: '/products',
      relatedFestivalId: null,
      relatedSalesCampaignId: null,
    },
  });
});

it('copies marketing settings into a new zero-budget draft with optional text and fresh dates', async () => {
  const save = vi.fn(async (_path: string, _request: RequestInit) => Response.json({ id }));
  vi.stubGlobal('fetch', save);
  render(
    <MarketingCampaignEditor
      copyFrom={{
        ...campaign,
        kind: 'MARKETING',
        name: 'موج قبلی',
        channel: 'organic',
        budgetToman: 0,
        goal: '',
        message: '',
        marketing: {
          destinationPath: '/guide',
          relatedFestivalId: id,
          relatedSalesCampaignId: null,
        },
      }}
    />,
  );
  expect(screen.getByLabelText('نام کمپین', { exact: false })).toHaveValue('نسخهٔ جدید موج قبلی');
  expect(screen.getByLabelText('زمان آغاز')).toHaveValue('');
  fireEvent.change(screen.getByLabelText('زمان آغاز'), {
    target: { value: campaign.startsTehran },
  });
  fireEvent.change(screen.getByLabelText('زمان پایان'), { target: { value: campaign.endsTehran } });
  fireEvent.click(screen.getByRole('button', { name: 'ذخیرهٔ پیش‌نویس' }));
  await waitFor(() => expect(save).toHaveBeenCalledOnce());
  const [path, request] = save.mock.calls[0];
  expect(path).toBe('/api/campaigns');
  expect(request.method).toBe('POST');
  const body = JSON.parse(String(request.body));
  expect(body).toMatchObject({
    activityVersion: 2,
    budgetToman: 0,
    channel: 'organic',
    marketing: { destinationPath: '/guide', relatedFestivalId: null, relatedSalesCampaignId: null },
  });
  expect(body).not.toHaveProperty('goal');
  expect(body).not.toHaveProperty('message');
});

it('keeps the saved collection and announcement when editing only landing details', async () => {
  const save = vi.fn(async (_path: string, _request: RequestInit) => Response.json({}));
  vi.stubGlobal('fetch', save);
  const landing = {
    slug: 'black-friday',
    seoMode: 'RECURRING',
    title: 'عنوان اولیه',
    story: 'شرح جشنواره',
    collectionMode: 'FILTERED',
    filters: { minimumQuantity: 3, brands: ['sample-brand'], sort: 'price-desc' },
    manualProductSlugs: [],
    placements: [
      { slot: 'COUNTDOWN', priority: 20, appearance: { display: { message: 'اعلان' } } },
    ],
  } as const;
  render(
    <CampaignLandingEditor
      campaign={campaign}
      editor={{
        revision: 7,
        landing: {
          ...landing,
          filters: { ...landing.filters, brands: [...landing.filters.brands] },
          manualProductSlugs: [],
          placements: [...landing.placements],
        },
      }}
      canWrite
      view="details"
    />,
  );
  fireEvent.change(screen.getByLabelText('عنوان صفحه', { exact: false }), {
    target: { value: 'عنوان ویرایش‌شده' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'ذخیرهٔ لندینگ' }));

  await waitFor(() => expect(router.refresh).toHaveBeenCalled());
  expect(JSON.parse(String(save.mock.calls[0][1].body))).toEqual({
    ...landing,
    expectedRevision: 7,
    title: 'عنوان ویرایش‌شده',
  });
});

it('saves the homepage slide position and catalog overlay as independent placements', async () => {
  const save = vi.fn<typeof fetch>(async () => new Response('{}'));
  vi.stubGlobal('fetch', save);
  render(
    <CampaignLandingEditor
      campaign={campaign}
      editor={{
        revision: 7,
        landing: {
          slug: campaign.slug,
          seoMode: 'RECURRING',
          title: campaign.name,
          story: '',
          collectionMode: 'FILTERED',
          filters: { minimumQuantity: 1 },
          manualProductSlugs: [],
          placements: [
            {
              slot: 'HOME_HERO',
              priority: 10,
              appearance: {
                mediaId: 'desktop-media',
                mobileMediaId: 'mobile-media',
                display: { homePosition: 2 },
              },
            },
          ],
        },
        placementMedia: [
          {
            slot: 'HOME_HERO',
            media: { id: 'desktop-media', mimeType: 'image/png', altText: 'دسکتاپ', url: null },
            mobileMedia: {
              id: 'mobile-media',
              mimeType: 'image/png',
              altText: 'موبایل',
              url: null,
            },
            stillMedia: null,
          },
        ],
      }}
      canWrite
      view="placements"
    />,
  );
  fireEvent.change(screen.getByLabelText('شمارهٔ اسلاید در صفحهٔ نخست'), {
    target: { value: '3' },
  });
  fireEvent.click(screen.getByRole('checkbox', { name: 'کاتالوگ محصولات' }));
  const catalog = screen
    .getByRole('checkbox', { name: 'کاتالوگ محصولات' })
    .closest('label')!.parentElement!;
  fireEvent.change(within(catalog).getByLabelText('درصد پوشش پشت نوشته'), {
    target: { value: '0' },
  });
  fireEvent.click(within(catalog).getByRole('checkbox', { name: 'نمایش دکمه' }));
  fireEvent.click(screen.getByRole('button', { name: 'ذخیرهٔ جایگاه‌ها' }));

  await waitFor(() => expect(router.refresh).toHaveBeenCalled());
  expect(JSON.parse(String(save.mock.calls[0][1]?.body)).placements).toMatchObject([
    {
      slot: 'HOME_HERO',
      appearance: {
        mediaId: 'desktop-media',
        mobileMediaId: 'mobile-media',
        display: { homePosition: 3 },
      },
    },
    { slot: 'CATALOG', appearance: { display: { textBackgroundOpacity: 0, showCta: false } } },
  ]);
});

it('marks the selected step and resumes the draft from the list in the same browser', () => {
  render(
    <>
      <FestivalWizardNavigation
        id={id}
        accountId="account"
        name={campaign.name}
        step="theme"
        remember
      />
      <FestivalDraftLink id={id} accountId="account" name="ادامهٔ جشنواره" />
    </>,
  );
  const nav = within(screen.getByRole('navigation', { name: 'مراحل جشنواره' }));
  expect(
    nav
      .getAllByRole('link')
      .map((link) =>
        new URL(link.getAttribute('href')!, 'https://test.invalid').searchParams.get('step'),
      ),
  ).toEqual([
    'basics',
    'products',
    'promotion',
    'theme',
    'landing',
    'placements',
    'marketing',
    'review',
  ]);
  expect(festivalStep('preview')).toBe('review');
  expect(nav.getByRole('link', { name: /تم جشنواره/ })).toHaveAttribute('aria-current', 'step');
  fireEvent.click(screen.getByRole('link', { name: 'ادامهٔ جشنواره' }));
  expect(router.push).toHaveBeenCalledWith(festivalStepHref(id, 'theme'));
});
