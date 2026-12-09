import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { SiteSettingsView } from '@/components/site-settings/site-settings-view';
import type { SiteSettingsData } from '@/lib/site-settings/site-settings-data';

const refresh = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }));

const data: SiteSettingsData = {
  failed: false,
  categories: [
    { id: 'category-1', label: 'انگشتر' },
    { id: 'category-2', label: 'گردنبند' },
  ],
  products: [
    { id: 'product-1', label: 'انگشتر مهتاب' },
    { id: 'product-2', label: 'گردنبند آوین' },
  ],
  brands: [
    { id: 'brand-1', label: 'تیفانی' },
    { id: 'brand-2', label: 'کارتیر' },
  ],
  countries: [
    { id: 'country-1', label: 'ایران' },
    { id: 'country-2', label: 'ایتالیا' },
    { id: 'country-3', label: 'ترکیه' },
    { id: 'country-4', label: 'تایلند' },
  ],
  settings: {
    headerCategoryIds: ['category-1'],
    announcement: {
      enabled: true,
      message: 'ارسال رایگان',
      countdownMode: 'NONE',
      durationSeconds: null,
      endsAt: null,
      ctaLabel: null,
      ctaHref: null,
    },
    catalogHeroEnabled: false,
    catalogHeroTitle: null,
    catalogHeroSubtitle: null,
    catalogHeroMediaId: null,
    catalogHeroMedia: null,
    catalogHeroMobileMediaId: null,
    catalogHeroMobileMedia: null,
    galleryName: 'گالری نقره حمیدیان',
    footerAbout: null,
    contactAddress: 'تهران',
    contactPhoneNumbers: ['02112345678'],
    contactEmail: 'hello@example.com',
    instagramUrl: null,
    telegramUrl: null,
    baleUrl: null,
    seoSiteName: 'نقره حمیدیان',
    seoDefaultTitle: 'فروشگاه نقره حمیدیان',
    seoTitleTemplate: '%s | گالری حمدیان',
    seoDefaultDescription: 'خرید آنلاین زیورآلات نقره',
    seoDefaultOgMediaId: null,
    seoDefaultOgMedia: null,
    seoOrganizationName: 'گالری نقره حمیدیان',
    seoOrganizationLogoMediaId: null,
    seoOrganizationLogoMedia: null,
    seoSocialProfileUrls: [],
    seoHomeTitle: null,
    seoHomeDescription: null,
    seoHomeOgMediaId: null,
    seoHomeOgMedia: null,
    updatedAt: '2026-09-08T12:00:00.000Z',
  },
  homepage: {
    primaryHeroSlides: [],
    secondaryHero: null,
    categoryIds: ['category-1'],
    popularProductIds: ['product-1'],
    featuredBrandIds: ['brand-1'],
    manufacturerCountriesEnabled: false,
    manufacturerCountryIds: [],
    updatedAt: null,
  },
};

const giftFinderIntro = {
  enabled: true,
  eyebrow: 'راهنمای هدیه',
  title: 'هدیه‌ای خاص',
  description: 'توضیح',
  actionLabel: 'پیدا کردن هدیه',
  note: null,
  desktopMediaId: 'desktop-id',
  desktopMedia: null,
  mobileMediaId: 'mobile-id',
  mobileMedia: null,
};

describe('SiteSettingsView', () => {
  beforeEach(() => {
    refresh.mockReset();
    vi.stubGlobal('fetch', vi.fn());
  });

  it('organizes homepage, header and footer settings in accessible tabs', () => {
    render(<SiteSettingsView data={data} canWrite />);

    expect(screen.getByRole('tab', { name: 'صفحه اصلی و Hero' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(screen.getByText('Hero اصلی صفحه خانه')).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'افزودن به محصولات محبوب' })).toHaveClass(
      'admin-select-trigger',
    );
    expect(screen.getByRole('combobox', { name: 'افزودن به محصولات محبوب' })).toBeEnabled();
    expect(screen.getByText('چیدمان محتوای صفحه اصلی')).toBeInTheDocument();
    expect(
      screen.getByRole('combobox', { name: 'افزودن به برندهای منتخب صفحه اصلی' }),
    ).toBeEnabled();
    expect(screen.getByRole('combobox', { name: 'افزودن به کشورهای منتخب صفحه اصلی' })).toHaveClass(
      'admin-select-trigger',
    );

    fireEvent.click(screen.getByRole('tab', { name: 'هدر و اعلان' }));
    expect(screen.getByLabelText(/^متن اعلان/)).toHaveValue('ارسال رایگان');
    expect(screen.getByText('پیمایش دسته‌بندی‌ها')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: 'فوتر و تماس' }));
    expect(screen.getByLabelText('نام گالری')).toHaveValue('گالری نقره حمیدیان');
    expect(screen.getByLabelText('شماره تماس ۱')).toHaveValue('۰۲۱۱۲۳۴۵۶۷۸');
  });

  it('saves header and announcement changes through the protected BFF', async () => {
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ updatedAt: '2026-09-08T13:00:00.000Z' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    render(<SiteSettingsView data={data} canWrite />);
    fireEvent.click(screen.getByRole('tab', { name: 'هدر و اعلان' }));
    fireEvent.change(screen.getByLabelText(/^متن اعلان/), {
      target: { value: 'ارسال رایگان امروز' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'ذخیره هدر و اعلان' }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/site-settings',
      expect.objectContaining({ method: 'PATCH' }),
    );
    const request = fetchMock.mock.calls[0]?.[1] as RequestInit;
    expect(JSON.parse(String(request.body))).toMatchObject({
      headerCategoryIds: ['category-1'],
      announcement: { message: 'ارسال رایگان امروز' },
    });
    expect(refresh).toHaveBeenCalled();
  });

  it('edits up to five contact phones and omits empty or duplicate values on save', async () => {
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ updatedAt: '2026-09-08T13:00:00.000Z' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    render(<SiteSettingsView data={data} canWrite />);
    fireEvent.click(screen.getByRole('tab', { name: 'فوتر و تماس' }));

    fireEvent.click(screen.getByRole('button', { name: 'افزودن شماره تماس' }));
    fireEvent.change(screen.getByLabelText('شماره تماس ۲'), {
      target: { value: '۰۹۱۲۳۴۵۶۷۸۹' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'افزودن شماره تماس' }));
    fireEvent.change(screen.getByLabelText('شماره تماس ۳'), {
      target: { value: '۰۹۱۲۳۴۵۶۷۸۹' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'افزودن شماره تماس' }));
    fireEvent.click(screen.getByRole('button', { name: 'افزودن شماره تماس' }));
    expect(screen.getByRole('button', { name: 'افزودن شماره تماس' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'ذخیره فوتر و تماس' }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const request = fetchMock.mock.calls[0]?.[1] as RequestInit;
    expect(JSON.parse(String(request.body))).toMatchObject({
      contactPhoneNumbers: ['02112345678', '09123456789'],
    });
  });

  it('keeps all settings read-only without settings.write', () => {
    render(<SiteSettingsView data={data} canWrite={false} />);

    expect(screen.getByText(/دسترسی شما فقط‌خواندنی است/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'ذخیره تنظیمات صفحه اصلی' })).toBeDisabled();
  });

  it('uses one content color for all elements of a homepage hero', async () => {
    const fetchMock = vi.mocked(fetch).mockResolvedValue(
      new Response(JSON.stringify({ updatedAt: '2026-09-16T12:00:00.000Z' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    render(
      <SiteSettingsView
        data={{
          ...data,
          homepage: {
            ...data.homepage!,
            primaryHeroSlides: [
              {
                id: 'slide-1',
                mediaId: 'media-1',
                media: {
                  id: 'media-1',
                  url: 'https://media.example.com/hero.webp',
                  mimeType: 'image/webp',
                  altText: 'Hero',
                },
                mobileMediaId: 'media-2',
                mobileMedia: {
                  id: 'media-2',
                  url: 'https://media.example.com/hero-mobile.webp',
                  mimeType: 'image/webp',
                  altText: 'Hero mobile',
                },
                title: 'کالکشن تازه',
                subtitle: 'درخشش نقره',
                actionLabel: 'مشاهده',
                actionHref: '/products',
                contentColor: '#FFFFFF',
                sortOrder: 1,
                isActive: true,
              },
            ],
          },
        }}
        canWrite
      />,
    );

    fireEvent.change(screen.getByLabelText('رنگ محتوای Hero'), {
      target: { value: '#c7a45a' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'ذخیره تنظیمات صفحه اصلی' }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());
    const request = fetchMock.mock.calls[0]?.[1] as RequestInit;
    expect(JSON.parse(String(request.body))).toMatchObject({
      primaryHeroSlides: [{ contentColor: '#C7A45A' }],
    });
  });

  it('saves configured popular products and featured brand order', async () => {
    const fetchMock = vi.mocked(fetch).mockResolvedValue(
      new Response(JSON.stringify({ updatedAt: '2026-09-17T12:00:00.000Z' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    render(<SiteSettingsView data={data} canWrite />);

    fireEvent.click(screen.getByRole('button', { name: 'ذخیره تنظیمات صفحه اصلی' }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());
    const request = fetchMock.mock.calls[0]?.[1] as RequestInit;
    expect(JSON.parse(String(request.body))).toMatchObject({
      popularProductIds: ['product-1'],
      featuredBrandIds: ['brand-1'],
    });
  });

  it('automatically enables the catalog hero after both responsive images are selected', async () => {
    const fetchMock = vi
      .mocked(fetch)
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            id: 'catalog-mobile-media',
            url: 'https://media.example.com/catalog-mobile.webp',
            mimeType: 'image/webp',
            altText: 'محصولات گالری حمیدیان',
          }),
          { status: 201, headers: { 'Content-Type': 'application/json' } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ updatedAt: '2026-10-12T18:30:00.000Z' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );
    render(
      <SiteSettingsView
        data={{
          ...data,
          settings: {
            ...data.settings!,
            catalogHeroEnabled: false,
            catalogHeroMediaId: 'catalog-desktop-media',
            catalogHeroMedia: {
              url: 'https://media.example.com/catalog-desktop.webp',
              altText: 'محصولات گالری حمیدیان',
            },
          },
        }}
        canWrite
      />,
    );

    expect(screen.getByLabelText('نمایش Hero محصولات')).not.toBeChecked();
    fireEvent.change(screen.getByLabelText('انتخاب تصویر'), {
      target: { files: [new File(['mobile'], 'catalog-mobile.webp', { type: 'image/webp' })] },
    });

    await waitFor(() => expect(screen.getByLabelText('نمایش Hero محصولات')).toBeChecked());
    fireEvent.click(screen.getByRole('button', { name: 'ذخیره Hero محصولات' }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    const request = fetchMock.mock.calls[1]?.[1] as RequestInit;
    expect(JSON.parse(String(request.body))).toMatchObject({
      catalogHeroEnabled: true,
      catalogHeroMediaId: 'catalog-desktop-media',
      catalogHeroMobileMediaId: 'catalog-mobile-media',
    });
  });

  it('prevents enabling manufacturer countries with fewer than four selections', () => {
    render(<SiteSettingsView data={data} canWrite />);

    fireEvent.click(screen.getByLabelText('نمایش سکشن کشورهای سازنده'));
    fireEvent.click(screen.getByRole('button', { name: 'ذخیره تنظیمات صفحه اصلی' }));

    expect(screen.getByText(/حداقل چهار کشور انتخاب کنید/)).toBeInTheDocument();
    expect(fetch).not.toHaveBeenCalled();
  });

  it('saves the homepage gift introduction with independent image selections and its visibility', async () => {
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockResolvedValue(Response.json({}));
    render(
      <SiteSettingsView
        canWrite
        data={{
          ...data,
          homepage: {
            ...data.homepage!,
            giftFinderIntro,
          },
        }}
      />,
    );
    fireEvent.change(screen.getByRole('textbox', { name: 'عنوان اصلی راهنمای هدیه' }), {
      target: { value: 'انتخاب هدیه برای تولد' },
    });
    fireEvent.click(screen.getByLabelText('نمایش راهنمای هدیه در صفحهٔ اصلی'));
    fireEvent.click(screen.getByRole('button', { name: 'ذخیره تنظیمات صفحه اصلی' }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/site-settings/homepage');
    expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body))).toMatchObject({
      giftFinderIntro: {
        enabled: false,
        title: 'انتخاب هدیه برای تولد',
        desktopMediaId: 'desktop-id',
        mobileMediaId: 'mobile-id',
      },
    });
  });

  it('preserves homepage edits made during a hero image upload', async () => {
    const fetchMock = vi.mocked(fetch);
    const desktopUpload = Promise.withResolvers<Response>();
    const mobileUpload = Promise.withResolvers<Response>();
    fetchMock
      .mockReturnValueOnce(desktopUpload.promise)
      .mockReturnValueOnce(mobileUpload.promise)
      .mockResolvedValueOnce(Response.json({}));
    render(
      <SiteSettingsView
        data={{ ...data, homepage: { ...data.homepage!, giftFinderIntro } }}
        canWrite
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'افزودن اسلاید' }));
    const [desktopInput, mobileInput] = screen.getAllByLabelText('انتخاب تصویر');
    fireEvent.change(desktopInput!, {
      target: { files: [new File(['desktop'], 'desktop.webp', { type: 'image/webp' })] },
    });
    fireEvent.change(mobileInput!, {
      target: { files: [new File(['mobile'], 'mobile.webp', { type: 'image/webp' })] },
    });
    fireEvent.change(screen.getByRole('textbox', { name: 'عنوان اصلی راهنمای هدیه' }), {
      target: { value: 'هدیه‌ای به‌یادماندنی' },
    });
    mobileUpload.resolve(Response.json({ id: 'hero-mobile', mimeType: 'image/webp' }));
    desktopUpload.resolve(Response.json({ id: 'hero-desktop', mimeType: 'image/webp' }));

    await waitFor(() => expect(screen.getAllByLabelText('جایگزینی تصویر')).toHaveLength(2));
    fireEvent.click(screen.getByRole('button', { name: 'ذخیره تنظیمات صفحه اصلی' }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3));
    expect(JSON.parse(String(fetchMock.mock.calls[2]?.[1]?.body))).toMatchObject({
      primaryHeroSlides: [{ mediaId: 'hero-desktop', mobileMediaId: 'hero-mobile' }],
      giftFinderIntro: { title: 'هدیه‌ای به‌یادماندنی' },
    });
  });
});
