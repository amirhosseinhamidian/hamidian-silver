import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ProductForm } from '@/components/products/product-form';
import type { Select } from '@/components/ui/select';
import type { AttributeDefinition } from '@/lib/catalog/catalog-attribute-model';
import type { ProductFormData } from '@/lib/catalog/catalog-data';
import type { ProductGiftOptions } from '@/lib/catalog/product-gift-options';
import type { AdminSupplierImportDraft } from '@/lib/supplier-imports/supplier-imports-model';
import type { ProductFormTemplate } from '@/lib/catalog/product-form-templates';
import { prepareProductDuplicate } from '@/lib/catalog/product-duplicate';
import type { AdminProduct } from '@/lib/catalog/catalog-model';

const router = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }));
const identity = vi.hoisted(() => ({ load: vi.fn() }));

vi.mock('next/navigation', () => ({ useRouter: () => router }));
vi.mock('@/components/ui/select', () => ({
  Select: ({
    id,
    name,
    value,
    defaultValue,
    options,
    placeholder,
    disabled,
    required,
    onValueChange,
    'aria-label': label,
    'aria-describedby': description,
  }: ComponentProps<typeof Select>) => (
    <select
      id={id}
      name={name}
      value={value}
      defaultValue={value === undefined ? (defaultValue ?? '') : undefined}
      disabled={disabled}
      required={required}
      aria-label={label}
      aria-describedby={description}
      onChange={(event) => onValueChange?.(event.currentTarget.value)}
    >
      {options.every((option) => option.value !== '') && <option value="">{placeholder}</option>}
      {options.map((option) => (
        <option key={option.value} value={option.value} disabled={option.disabled}>
          {option.label}
        </option>
      ))}
    </select>
  ),
}));
vi.mock('@/lib/catalog/product-identity', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/catalog/product-identity')>()),
  loadProductIdentity: identity.load,
}));

const clearIdentity = {
  similarProducts: [],
  slugConflict: false,
  supplierConflict: false,
  conflictingSkus: [],
};
beforeEach(() => identity.load.mockReset().mockResolvedValue(clearIdentity));

afterEach(() => vi.unstubAllGlobals());

function stagedImageResponse(path: string) {
  return Response.json(
    {
      id: path.split('/').at(-1),
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
    },
    { status: 201 },
  );
}

const data: ProductFormData = {
  product: null,
  brands: [],
  countries: [],
  categories: [
    { id: '10000000-0000-4000-8000-000000000001', name: 'انگشتر', active: true, parentId: null },
  ],
  sizes: [],
  sizeGroups: [],
};

const fineness: AttributeDefinition = {
  code: 'silver-fineness',
  label: 'عیار نقره',
  kind: 'NUMBER',
  unit: 'PER_MILLE',
  source: 'MANUAL',
  version: 1,
  isActive: true,
  isRequired: true,
  sortOrder: 1,
  categoryIds: [data.categories[0]!.id],
  excludedCategoryIds: [],
  options: [],
  legacyMappings: [],
  legacyTextKeys: ['عیار نقره'],
};

const importDraft: AdminSupplierImportDraft = {
  id: '10000000-0000-4000-8000-000000000020',
  sourceProductKey: '10611820',
  sourceUrl: 'https://bsjsilver.com/product/10611820-item',
  sourceSku: '10611820',
  title: 'دستبند نقره رودیوم',
  description: 'توضیحات دریافت‌شده',
  sourceCategory: 'دستبند',
  supplierRetailPriceToman: 24_638_000,
  sourceAvailability: 'IN_STOCK',
  catalogCategoryId: null,
  weightGrams: 13.78,
  attributes: [{ key: 'نوع آبکاری', value: 'رودیوم' }],
  imageUrls: ['https://bsjsilver.com/images/item.jpg'],
  status: 'PENDING_REVIEW',
  product: null,
  importedAt: null,
  importedBy: null,
  lastCrawledAt: '2026-09-28T06:00:00.000Z',
  updatedAt: '2026-09-28T06:00:00.000Z',
  source: {
    id: '10000000-0000-4000-8000-000000000021',
    name: 'سایت اصلی',
    hostname: 'bsjsilver.com',
    supplierName: 'بی‌اس‌جی',
    supplierCode: 'BSJ',
  },
  reviewedBy: null,
};

function selectProductKind(kind: 'WATCH' | 'JEWELRY') {
  fireEvent.change(screen.getByLabelText(/نوع کالا/), { target: { value: kind } });
}

describe('ProductForm', { timeout: 20_000 }, () => {
  it('reviews a duplicated product, saves to its own draft endpoint and retries the same body', async () => {
    const lookup = { id: '10000000-0000-4000-8000-000000000075', name: 'برند مبدأ' };
    const source: AdminProduct = {
      id: '10000000-0000-4000-8000-000000000076',
      name: 'انگشتر مبدأ',
      slug: 'origin-ring',
      kind: 'JEWELRY',
      status: 'ACTIVE',
      sizeMode: 'NONE',
      purchaseMode: 'COMPOSITE',
      createdAt: '',
      updatedAt: '',
      brand: lookup,
      country: null,
      shortDescription: 'متن کوتاه',
      description: 'توضیحات مبدأ',
      categories: [data.categories[0]!],
      primaryCategoryId: data.categories[0]!.id,
      sizeGroup: null,
      salePriceToman: 200_000,
      compareAtPriceToman: null,
      seoTitle: 'عنوان مبدأ',
      seoDescription: 'توضیح سئو',
      seoCanonicalPath: '/products/origin-ring',
      seoNoIndex: true,
      seoOgMediaId: 'old-og',
      seoOgMedia: null,
      media: [],
      mediaCount: 7,
      attributes: [{ id: 'old-attribute', key: 'مدل', value: 'نمونه', sortOrder: 1 }],
      defaultPlatingType: 'RHODIUM',
      platingTypes: ['GOLD'],
      variants: [
        {
          id: 'old-part',
          name: 'جزء',
          sku: 'OLD-PART',
          salePriceToman: null,
          compareAtPriceToman: null,
          weightGrams: 2.125,
          lengthMm: 15,
          active: true,
          inventoryMode: 'OWN',
          components: [],
          size: null,
        },
        {
          id: 'old-bundle',
          name: 'بسته',
          sku: 'OLD-BUNDLE',
          salePriceToman: 250_000,
          compareAtPriceToman: null,
          weightGrams: null,
          active: false,
          inventoryMode: 'COMPONENTS',
          components: [{ variantId: 'old-part', quantity: 2, sku: 'OLD-PART', name: 'جزء' }],
          size: null,
        },
      ],
    };
    const complement = {
      id: '10000000-0000-4000-8000-000000000077',
      name: 'زنجیر همراه',
      slug: 'companion-chain',
      skus: [],
      thumbnailUrl: null,
      thumbnailAlt: null,
    };
    const formData = {
      ...data,
      brands: [lookup],
      products: [complement],
      complementProductIds: [complement.id],
    };
    const duplicate = prepareProductDuplicate(
      source,
      formData,
      [
        {
          definition: fineness,
          definitionVersion: fineness.version,
          revision: 5,
          legacyValue: null,
          value: { number: 925, unit: 'PER_MILLE' },
        },
      ],
      [fineness],
      null,
    );
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new Error('connection lost'))
      .mockResolvedValueOnce(Response.json({ id: 'new-draft' }, { status: 201 }));
    vi.stubGlobal('fetch', fetchMock);
    const { container } = render(
      <ProductForm
        data={formData}
        mode="create"
        duplicate={duplicate}
        attributeDefinitions={[fineness]}
      />,
    );
    const form = container.querySelector('form')!;
    expect(container.querySelector('#product-name')).toHaveValue(source.name);
    expect(container.querySelector('#product-slug')).toHaveValue('');
    expect(container.querySelector('#product-seo-title')).toHaveValue(source.seoTitle);
    expect(container.querySelector('#product-seo-canonical-path')).toBeNull();
    expect(container.querySelector('input[type="file"]')).toBeNull();
    expect(container.querySelector('#product-typed-silver-fineness')).toHaveValue('925');
    fireEvent.change(container.querySelector('#product-slug')!, {
      target: { value: 'similar-ring' },
    });
    fireEvent.submit(form);
    expect(screen.getByText('برند و کشور را در فرم بازبینی و تأیید کنید.')).toBeVisible();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(container.querySelector('input[name="complementProductIds"]')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'افزودن مکمل‌های مبدأ به پیش‌نویس' }));
    expect(container.querySelector('input[name="complementProductIds"]')).toHaveValue(
      complement.id,
    );
    fireEvent.click(container.querySelector('#duplicate-review-references')!);
    fireEvent.submit(form);
    const retry = await screen.findByText('پیگیری همان ثبت', { exact: true });
    fireEvent.click(retry);
    await waitFor(() => expect(router.push).toHaveBeenCalledWith('/products/new-draft/edit'));
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const [url, first] = fetchMock.mock.calls[0]!;
    expect(url).toBe(`/api/catalog/products/${source.id}/duplicates`);
    const body = JSON.parse(String(first.body));
    expect(fetchMock.mock.calls[1]![1].body).toBe(first.body);
    expect(body).toMatchObject({
      slug: 'similar-ring',
      brandId: lookup.id,
      defaultPlatingType: 'RHODIUM',
      complementProductIds: [complement.id],
      platingTypes: ['GOLD'],
      seoTitle: source.seoTitle,
      typedAttributes: [{ code: fineness.code, expectedRevision: 0, value: { number: 925 } }],
      variants: [
        { draftRowId: 'duplicate-variant-1', weightGrams: 2.125, lengthMm: 15 },
        {
          draftRowId: 'duplicate-variant-2',
          isActive: false,
          components: [{ componentDraftRowId: 'duplicate-variant-1', quantity: 2 }],
        },
      ],
    });
    for (const field of [
      'status',
      'media',
      'supplierImportDraftId',
      'seoOgMediaId',
      'seoCanonicalPath',
    ])
      expect(body).not.toHaveProperty(field);
    expect(String(first.body)).not.toContain('OLD-');
    expect(body.variants[0]).not.toHaveProperty('initialInventory');
  }, 30_000);

  function fillIdentity() {
    fireEvent.change(screen.getByLabelText(/نام محصول/), { target: { value: 'انگشتر نقره کیان' } });
    fireEvent.change(screen.getByLabelText(/اسلاگ محصول/), {
      target: { value: 'kian-silver-ring' },
    });
    fireEvent.change(screen.getByLabelText('قیمت فروش پیش‌فرض'), { target: { value: '150000' } });
    fireEvent.change(screen.getByLabelText(/SKU تنوع ۱/), { target: { value: 'KIAN-1' } });
    selectProductKind('JEWELRY');
  }

  it('previews the automatic canonical and explicitly confirms a similar name before saving', async () => {
    const fetchMock = vi.fn().mockResolvedValue(Response.json({ id: 'identity-product' }));
    identity.load.mockResolvedValue({
      ...clearIdentity,
      similarProducts: [
        {
          id: 'product-other',
          name: 'انگشتر نقره کیان سبک',
          slug: 'other-ring',
          status: 'ACTIVE',
          exact: false,
          score: 76,
        },
      ],
    });
    vi.stubGlobal('fetch', fetchMock);
    const { container } = render(<ProductForm data={data} mode="create" />);
    fillIdentity();
    expect(screen.getByText('/products/kian-silver-ring', { selector: 'bdi' })).toBeVisible();
    fireEvent.submit(container.querySelector('form')!);
    expect(await screen.findByText('شباهت نوشتاری ۷۶٪', { exact: false })).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'ذخیره با همین نام' }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const payload = JSON.parse(String(fetchMock.mock.calls[0]![1].body));
    expect(payload).toMatchObject({ name: 'انگشتر نقره کیان', slug: 'kian-silver-ring' });
    expect(payload.seoCanonicalPath).toBeNull();
  }, 30_000);

  it('blocks reserved slugs and existing SKUs and reruns the check after an identity change', async () => {
    const fetchMock = vi.fn().mockResolvedValue(Response.json({ id: 'corrected-product' }));
    identity.load.mockResolvedValueOnce({
      ...clearIdentity,
      slugConflict: true,
      conflictingSkus: ['KIAN-1'],
    });
    vi.stubGlobal('fetch', fetchMock);
    const { container } = render(<ProductForm data={data} mode="create" />);
    fillIdentity();
    fireEvent.submit(container.querySelector('form')!);
    expect(await screen.findByText('این SKU قبلاً ثبت شده است.')).toBeVisible();
    expect(screen.getByLabelText(/اسلاگ محصول/)).toHaveAttribute('aria-invalid', 'true');
    expect(fetchMock).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText(/اسلاگ محصول/), { target: { value: 'available-ring' } });
    fireEvent.change(screen.getByLabelText(/SKU تنوع ۱/), { target: { value: 'KIAN-2' } });
    fireEvent.submit(container.querySelector('form')!);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(identity.load).toHaveBeenLastCalledWith(
      expect.objectContaining({
        slug: 'available-ring',
        skus: ['KIAN-2'],
      }),
    );
  }, 30_000);

  const templateCategory = data.categories[0]!.id;
  const texture: AttributeDefinition = {
    ...fineness,
    code: 'surface-texture',
    label: 'پرداخت سطح',
    kind: 'SELECT',
    unit: 'NONE',
    isRequired: false,
    options: [
      { code: 'polished', label: 'براق' },
      { code: 'matte', label: 'مات' },
    ],
    legacyTextKeys: ['پرداخت سطح'],
  };
  const standardTemplate: ProductFormTemplate = {
    id: '10000000-0000-4000-8000-000000000090',
    title: 'قالب براق',
    categoryId: templateCategory,
    isActive: true,
    isDefault: true,
    revision: 1,
    defaultPlatingType: 'RHODIUM',
    attributes: [
      {
        code: texture.code,
        definitionVersion: texture.version,
        defaultValue: { optionCode: 'polished' },
      },
    ],
  };
  const alternateTemplate: ProductFormTemplate = {
    ...standardTemplate,
    id: '10000000-0000-4000-8000-000000000091',
    title: 'قالب مات',
    isDefault: false,
    defaultPlatingType: 'GOLD',
    attributes: [
      {
        code: texture.code,
        definitionVersion: texture.version,
        defaultValue: { optionCode: 'matte' },
      },
    ],
  };

  function choose(label: string, optionLabel: string) {
    const control = screen.getByLabelText<HTMLSelectElement>(label, { exact: true });
    const option = within(control).getByRole<HTMLOptionElement>('option', { name: optionLabel });
    fireEvent.change(control, { target: { value: option.value } });
  }

  function confirmTemplateChange() {
    fireEvent.click(screen.getByText('تأیید تغییر', { exact: true }));
  }

  it('retains the next-product action through identity review and retries the same creation', async () => {
    const savedId = '10000000-0000-4000-8000-000000000101';
    const fetchMock = vi
      .fn()
      .mockImplementationOnce(stagedImageResponse)
      .mockRejectedValueOnce(new TypeError('response lost'))
      .mockResolvedValueOnce(Response.json({ id: savedId }, { status: 201 }));
    identity.load.mockResolvedValue({
      ...clearIdentity,
      similarProducts: [
        {
          id: 'existing',
          name: 'انگشتر مشابه',
          slug: 'similar',
          status: 'DRAFT',
          exact: false,
          score: 75,
        },
      ],
    });
    vi.stubGlobal('fetch', fetchMock);
    render(
      <ProductForm
        data={data}
        mode="create"
        templates={[standardTemplate]}
        carriedTemplate={standardTemplate.id}
        attributeDefinitions={[texture]}
      />,
    );
    fillIdentity();
    fireEvent.change(screen.getByLabelText('انتخاب تصاویر محصول از دستگاه'), {
      target: { files: [new File(['front'], 'front.webp', { type: 'image/webp' })] },
    });
    fireEvent.click(screen.getByRole('button', { name: 'ساخت و افزودن محصول بعدی' }));
    const approve = await screen.findByRole('button', { name: 'ذخیره با همین نام' });
    expect(fetchMock).not.toHaveBeenCalled();
    fireEvent.click(approve);

    const retry = await screen.findByRole('button', { name: 'پیگیری همان ثبت' });
    expect(router.push).not.toHaveBeenCalled();
    expect(screen.getByLabelText(/اسلاگ محصول/)).toHaveValue('kian-silver-ring');
    expect(screen.getByText('۱ از ۱۲ تصویر')).toBeVisible();
    expect(screen.getByRole('button', { name: 'ساخت و افزودن محصول بعدی' })).toBeDisabled();
    fireEvent.click(retry);
    await waitFor(() =>
      expect(router.push).toHaveBeenCalledWith(
        `/products/new?template=${standardTemplate.id}&after=${savedId}`,
      ),
    );
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      expect.stringMatching(/^\/api\/catalog\/image-uploads\//u),
      '/api/catalog/products',
      '/api/catalog/products',
    ]);
    expect(fetchMock.mock.calls[2]![1].body).toBe(fetchMock.mock.calls[1]![1].body);
  }, 30_000);

  it('opens the details of the newly created product and locks saves during navigation', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(Response.json({ id: 'new-details' }, { status: 201 }));
    vi.stubGlobal('fetch', fetchMock);
    render(<ProductForm data={data} mode="create" />);
    fillIdentity();
    const details = screen.getByRole('button', { name: 'ساخت و مشاهدهٔ جزئیات' });
    const next = screen.getByRole('button', { name: 'ساخت و افزودن محصول بعدی' });
    fireEvent.click(details);
    expect(next).toBeDisabled();
    await waitFor(() => expect(router.push).toHaveBeenCalledWith('/products/new-details/edit'));
    fireEvent.click(next);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  }, 30_000);

  it('previews locally and saves a draft by keyboard even when published status is selected', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(Response.json({ id: 'new-draft' }, { status: 201 }));
    vi.stubGlobal('fetch', fetchMock);
    const { container } = render(
      <ProductForm
        data={data}
        mode="create"
        initialStockWarehouses={[
          {
            id: '10000000-0000-4000-8000-000000000240',
            code: 'MAIN',
            name: 'انبار فروشگاه',
            isDefault: true,
            isActive: true,
            createdAt: '',
            updatedAt: '',
          },
        ]}
      />,
    );
    fillIdentity();
    const status = container.querySelector<HTMLSelectElement>('select[name="status"]')!;
    fireEvent.change(status, { target: { value: 'ACTIVE' } });
    expect(status.value).toBe('ACTIVE');
    const name = screen.getByLabelText(/نام محصول/);
    fireEvent.keyDown(name, { key: 'Enter', ctrlKey: true, isComposing: true });
    fireEvent.keyDown(name, { key: 'Enter', ctrlKey: true, repeat: true });
    fireEvent.keyDown(screen.getByLabelText('توضیحات کامل'), { key: 'Enter', ctrlKey: true });
    expect(identity.load).not.toHaveBeenCalled();
    fireEvent.keyDown(name, { key: 'Enter', metaKey: true, shiftKey: true });
    const preview = screen.getByText('پیش‌نمایش ثبت', { selector: 'summary' });
    expect(preview.closest('details')?.open).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
    fireEvent.keyDown(name, { key: 'Enter', ctrlKey: true });
    await waitFor(() => expect(router.push).toHaveBeenCalledWith('/products/new-draft/edit'));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(JSON.parse(String(fetchMock.mock.calls[0]![1].body))).toMatchObject({ status: 'DRAFT' });
  }, 30_000);

  it('applies the category default without a template choice and retains only the template for the next product', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(Response.json({ id: 'template-product' }, { status: 201 }));
    vi.stubGlobal('fetch', fetchMock);
    const props = {
      data,
      mode: 'create' as const,
      templates: [standardTemplate, alternateTemplate],
      attributeDefinitions: [fineness, texture],
    };
    const current = render(<ProductForm {...props} />);
    fireEvent.change(screen.getByLabelText(/نام محصول/), { target: { value: 'محصول نخست' } });
    fireEvent.change(screen.getByLabelText(/اسلاگ محصول/), {
      target: { value: 'template-product' },
    });
    fireEvent.change(screen.getByLabelText('قیمت فروش پیش‌فرض'), { target: { value: '150000' } });
    selectProductKind('JEWELRY');
    fireEvent.click(screen.getByRole('checkbox', { name: 'انگشتر' }));
    expect(screen.getByText('قالب فعلی · قالب براق')).toBeVisible();
    expect(screen.queryByText('بازبینی تغییر قالب یا دسته')).not.toBeInTheDocument();
    expect(screen.getByLabelText('پرداخت سطح', { exact: true })).toHaveTextContent('براق');
    const requiredFineness = screen.getByLabelText(/عیار نقره/);
    expect(requiredFineness).toHaveValue('');
    fireEvent.change(requiredFineness, { target: { value: '925' } });
    fireEvent.click(screen.getByRole('button', { name: 'ساخت محصول' }));
    await waitFor(() =>
      expect(router.push).toHaveBeenCalledWith(
        `/variants/template-product?template=${standardTemplate.id}`,
      ),
    );
    const payload = JSON.parse(String(fetchMock.mock.calls[0]![1].body));
    expect(payload).toMatchObject({
      categoryIds: [templateCategory],
      defaultPlatingType: 'RHODIUM',
      typedAttributes: [
        { code: fineness.code, value: { number: 925, unit: 'PER_MILLE' } },
        { code: texture.code, value: { optionCode: 'polished' } },
      ],
    });
    current.unmount();
    render(<ProductForm {...props} carriedTemplate={standardTemplate.id} />);
    expect(screen.getByRole('checkbox', { name: 'انگشتر' })).toBeChecked();
    expect(screen.getByLabelText('پرداخت سطح', { exact: true })).toHaveTextContent('براق');
    expect(screen.getByLabelText(/نام محصول/)).toHaveValue('');
    expect(screen.getByLabelText(/عیار نقره/)).toHaveValue('');
    expect(screen.getByLabelText(/SKU تنوع ۱/)).toHaveValue('');
  }, 30_000);

  it('previews template conflicts, preserves compatible data and leaves the required field available in the raw form', () => {
    render(
      <ProductForm
        data={data}
        mode="create"
        attributeDefinitions={[fineness, texture]}
        templates={[standardTemplate, alternateTemplate]}
        carriedTemplate={standardTemplate.id}
      />,
    );
    fireEvent.change(screen.getByLabelText(/نام محصول/), { target: { value: 'نام واردشده' } });
    fireEvent.change(screen.getByLabelText(/عیار نقره/), { target: { value: '950' } });
    choose('نوع آبکاری پیش‌فرض', 'آبکاری رزگلد');
    choose('تغییر قالب', 'قالب مات');
    expect(screen.getByText('بازبینی تغییر قالب یا دسته')).toBeVisible();
    expect(screen.getByText(/مقدار فعلی «آبکاری رزگلد»/)).toBeVisible();
    confirmTemplateChange();
    expect(screen.getByText('قالب فعلی · قالب مات')).toBeVisible();
    expect(screen.getByLabelText('نوع آبکاری پیش‌فرض')).toHaveTextContent('رزگلد');
    expect(screen.getByLabelText('پرداخت سطح', { exact: true })).toHaveTextContent('مات');
    expect(screen.getByLabelText(/عیار نقره/)).toHaveValue('950');
    choose('تغییر قالب', 'فرم خام');
    confirmTemplateChange();
    expect(screen.getByText('قالب فعلی · فرم خام')).toBeVisible();
    expect(screen.getByText('ویژگی‌های ساختاریافتهٔ تکمیلی')).toBeInTheDocument();
    expect(screen.getByLabelText(/عیار نقره/)).toHaveValue('950');
    expect(screen.getByLabelText(/نام محصول/)).toHaveValue('نام واردشده');
  }, 30_000);

  it('restores an entered value when its category is selected again', () => {
    const { container } = render(
      <ProductForm
        data={data}
        mode="create"
        attributeDefinitions={[fineness, texture]}
        templates={[standardTemplate]}
        carriedTemplate={standardTemplate.id}
      />,
    );
    const finenessField = () =>
      container.querySelector<HTMLInputElement>('#product-typed-silver-fineness');
    fireEvent.change(finenessField()!, { target: { value: '950' } });
    const category = container.querySelector(`#category-${templateCategory}`)!;
    fireEvent.click(category);
    expect(screen.getByText(/خارج از دامنهٔ دسته · عیار نقره/)).toBeVisible();
    confirmTemplateChange();
    expect(finenessField()).toBeNull();
    fireEvent.click(category);
    expect(finenessField()).toHaveValue('950');
  }, 30_000);

  it('uses the mapped supplier category and preserves source text, with raw fallback for a disabled carried template', () => {
    const current = render(
      <ProductForm
        data={data}
        mode="create"
        attributeDefinitions={[fineness, texture]}
        templates={[standardTemplate, alternateTemplate]}
        carriedTemplate={alternateTemplate.id}
        importDraft={{
          ...importDraft,
          catalogCategoryId: templateCategory,
          imageUrls: [],
          attributes: [{ key: 'پرداخت سطح', value: 'پرداخت تأمین‌کننده' }],
        }}
      />,
    );
    expect(screen.getByText('قالب فعلی · قالب براق')).toBeVisible();
    expect(screen.getByLabelText('پرداخت سطح', { exact: true })).toHaveTextContent('بدون مقدار');
    expect(screen.getByText(/متن ثبت‌شدهٔ قبلی یا منبع پرداخت تأمین‌کننده/)).toBeVisible();
    expect(screen.getByText(/مقدار منبع به بازبینی نیاز دارد/)).toBeVisible();
    fireEvent.change(screen.getByLabelText('قیمت فروش پیش‌فرض'), { target: { value: '1800000' } });
    choose('تغییر قالب', 'قالب مات');
    confirmTemplateChange();
    expect(screen.getByText('قالب فعلی · قالب مات')).toBeVisible();
    expect(screen.getByLabelText('پرداخت سطح', { exact: true })).toHaveTextContent('بدون مقدار');
    expect(screen.getByLabelText(/وزن تنوع ۱/)).toHaveValue('13.78');
    expect(screen.getByLabelText('قیمت فروش پیش‌فرض')).toHaveValue('۱٬۸۰۰٬۰۰۰');
    current.unmount();
    render(
      <ProductForm
        data={data}
        mode="create"
        attributeDefinitions={[fineness, texture]}
        templates={[{ ...standardTemplate, isActive: false }]}
        carriedTemplate={standardTemplate.id}
      />,
    );
    expect(screen.getByText('قالب فعلی · فرم خام')).toBeVisible();
    expect(screen.getByText(/قالب ثبت قبلی دیگر در دسترس نیست/)).toBeVisible();
  }, 30_000);

  it('starts an unmapped supplier in the raw form and applies the category template once selected', () => {
    render(
      <ProductForm
        data={data}
        mode="create"
        importDraft={{ ...importDraft, imageUrls: [] }}
        attributeDefinitions={[texture]}
        templates={[
          standardTemplate,
          { ...standardTemplate, id: alternateTemplate.id, title: 'قالب عمومی', categoryId: null },
        ]}
      />,
    );

    expect(screen.getByText('قالب فعلی · فرم خام')).toBeVisible();
    expect(screen.getByText(/برای دستهٔ منبع نگاشت فعال وجود ندارد/)).toBeVisible();
    fireEvent.click(screen.getByLabelText('انگشتر', { exact: true }));
    expect(screen.getByText('قالب فعلی · قالب براق')).toBeVisible();
    expect(screen.getByLabelText('پرداخت سطح', { exact: true })).toHaveTextContent('براق');
  });

  it('submits the three gift groups together, preserves unavailable selections, and keeps legacy recipients separate', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(new Response(JSON.stringify({ id: 'gift-product' }), { status: 201 }));
    vi.stubGlobal('fetch', fetchMock);
    const categoryId = data.categories[0]!.id;
    const giftDefinitions = [
      {
        code: 'gift-recipient',
        label: 'گیرنده هدیه',
        options: [
          { code: 'mother', label: 'مادر' },
          { code: 'friend', label: 'دوست' },
          { code: 'hidden', label: 'گزینهٔ غیرفعال' },
        ],
      },
      {
        code: 'gift-occasion',
        label: 'مناسبت هدیه',
        options: [
          { code: 'birthday', label: 'تولد' },
          { code: 'wedding', label: 'ازدواج' },
        ],
      },
      {
        code: 'gift-style',
        label: 'سبک هدیه',
        options: [
          { code: 'minimal', label: 'مینیمال' },
          { code: 'classic', label: 'کلاسیک' },
          { code: 'outside', label: 'سبک خارج دسته' },
        ],
      },
      { code: 'intended-for', label: 'مخاطب قدیمی', options: [{ code: 'women', label: 'بانوان' }] },
    ].map((item): AttributeDefinition => ({
      ...fineness,
      kind: 'MULTI_SELECT',
      unit: 'NONE',
      isRequired: false,
      ...item,
    }));
    const settings: ProductGiftOptions = {
      enabled: true,
      options: {
        recipient: [
          { value: 'recipient:mother', label: 'مادر' },
          { value: 'recipient:friend', label: 'دوست' },
          { value: 'women', label: 'بانوان' },
        ],
        occasion: [
          { value: 'birthday', label: 'تولد' },
          { value: 'wedding', label: 'ازدواج' },
        ],
        style: [
          { value: 'minimal', label: 'مینیمال', categoryIds: [categoryId] },
          { value: 'classic', label: 'کلاسیک' },
          { value: 'outside', label: 'سبک خارج دسته', categoryIds: ['another-branch'] },
        ],
      },
    };
    const draft = { ...importDraft, catalogCategoryId: categoryId, imageUrls: [] };
    const { unmount } = render(
      <ProductForm
        data={data}
        mode="create"
        importDraft={draft}
        attributeDefinitions={giftDefinitions}
        giftOptions={settings}
      />,
    );
    expect(screen.getByText(/اطلاعات هدیه‌یاب کامل نیست/)).toBeInTheDocument();
    expect(screen.queryByRole('checkbox', { name: 'گزینهٔ غیرفعال' })).not.toBeInTheDocument();
    expect(screen.queryByRole('checkbox', { name: 'سبک خارج دسته' })).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('جست‌وجو در گیرنده هدیه'), {
      target: { value: 'دوست' },
    });
    expect(screen.queryByRole('checkbox', { name: 'مادر' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('checkbox', { name: 'انتخاب همهٔ نتایج جست‌وجو' }));
    expect(screen.getByRole('checkbox', { name: 'دوست' })).toBeChecked();
    fireEvent.change(screen.getByLabelText('جست‌وجو در گیرنده هدیه'), { target: { value: '' } });
    expect(screen.getByRole('checkbox', { name: 'مادر' })).not.toBeChecked();
    for (const label of ['گیرنده هدیه', 'مناسبت هدیه', 'سبک هدیه']) {
      fireEvent.click(
        within(screen.getByRole('group', { name: label })).getByRole('checkbox', {
          name: 'انتخاب همهٔ گزینه‌ها',
        }),
      );
    }
    expect(screen.queryByText(/اطلاعات هدیه‌یاب کامل نیست/)).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('قیمت فروش پیش‌فرض'), { target: { value: '1800000' } });
    selectProductKind('JEWELRY');
    fireEvent.click(screen.getByRole('button', { name: 'ساخت محصول' }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(JSON.parse(String(init.body))).toMatchObject({
      attributes: [{ key: 'نوع آبکاری', value: 'رودیوم' }],
      typedAttributes: [
        {
          code: 'gift-recipient',
          expectedRevision: 0,
          value: { optionCodes: ['friend', 'mother'] },
        },
        {
          code: 'gift-occasion',
          expectedRevision: 0,
          value: { optionCodes: ['birthday', 'wedding'] },
        },
        { code: 'gift-style', expectedRevision: 0, value: { optionCodes: ['minimal', 'classic'] } },
      ],
    });

    unmount();
    const recipient = giftDefinitions[0]!;
    const legacy = giftDefinitions[3]!;
    render(
      <ProductForm
        data={{
          ...data,
          product: {
            id: 'gift-product',
            name: 'انگشتر نقره',
            slug: 'silver-gift-ring',
            kind: 'JEWELRY',
            status: 'DRAFT',
            purchaseMode: 'SIMPLE',
            sizeMode: 'NONE',
            sizeGroup: null,
            shortDescription: null,
            description: null,
            salePriceToman: 1800000,
            compareAtPriceToman: null,
            seoTitle: null,
            seoDescription: null,
            seoCanonicalPath: null,
            seoNoIndex: false,
            seoOgMediaId: null,
            seoOgMedia: null,
            createdAt: '',
            updatedAt: '',
            brand: null,
            country: null,
            categories: [{ id: categoryId, name: 'انگشتر' }],
            variants: [],
            media: [],
            attributes: [],
            mediaCount: 0,
          },
        }}
        mode="edit"
        attributeDefinitions={giftDefinitions}
        giftOptions={settings}
        initialTypedAttributes={[
          {
            definition: recipient,
            definitionVersion: 1,
            revision: 1,
            legacyValue: null,
            value: { optionCodes: ['mother', 'hidden'] },
          },
          {
            definition: legacy,
            definitionVersion: 1,
            revision: 1,
            legacyValue: null,
            value: { optionCodes: ['women'] },
          },
        ]}
      />,
    );
    expect(screen.getByRole('checkbox', { name: 'مادر' })).toBeChecked();
    expect(screen.getByText(/خارج از دسترس: گزینهٔ غیرفعال/)).toBeInTheDocument();
    fireEvent.click(screen.getByText('اطلاعات قدیمی مخاطب محصول'));
    expect(screen.getByRole('checkbox', { name: 'بانوان' })).toBeChecked();
    const recipientGroup = within(screen.getByRole('group', { name: 'گیرنده هدیه' }));
    const selectAll = recipientGroup.getByRole('checkbox', { name: 'انتخاب همهٔ گزینه‌ها' });
    fireEvent.click(selectAll);
    fireEvent.click(selectAll);
    expect(recipientGroup.getByRole('checkbox', { name: 'مادر' })).not.toBeChecked();
    expect(screen.getByText(/خارج از دسترس: گزینهٔ غیرفعال/)).toBeInTheDocument();
    fireEvent.click(selectAll);
    fireEvent.click(screen.getByRole('button', { name: 'ذخیره تغییرات' }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3));
    const [path, second] = fetchMock.mock.calls[1] as [string, RequestInit];
    expect(path).toBe('/api/catalog/products/gift-product');
    expect(second.method).toBe('PATCH');
    const updates = JSON.parse(String(second.body)).typedAttributes;
    expect(updates).toEqual([
      {
        code: 'gift-recipient',
        definitionVersion: 1,
        expectedRevision: 1,
        value: { optionCodes: ['hidden', 'mother', 'friend'] },
      },
    ]);
  });

  it('requires the operator to classify a supplier draft before creating a product', () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    render(<ProductForm data={data} mode="create" importDraft={importDraft} />);

    const form = screen.getByLabelText(/نوع کالا/).closest('form');
    if (!form) throw new Error('Missing product form');
    fireEvent.submit(form);

    expect(screen.getByText('نوع کالا را مشخص کنید.')).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('keeps a BSJ watch draft untouched and makes no image or product request', () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    render(<ProductForm data={data} mode="create" importDraft={importDraft} />);

    selectProductKind('WATCH');
    fireEvent.click(screen.getByRole('button', { name: 'ساخت محصول' }));

    expect(screen.getByText(/ساعت در کاتالوگ فروشگاه پذیرفته نمی‌شود/)).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('shows required attributes inherited from a parent and respects excluded branches', () => {
    const parent = data.categories[0]!;
    const child = { id: 'category-child', name: 'انگشتر زنانه', active: true, parentId: parent.id };
    const excluded = {
      id: 'category-excluded',
      name: 'انگشتر سنگی',
      active: true,
      parentId: parent.id,
    };
    render(
      <ProductForm
        data={{ ...data, categories: [parent, child, excluded] }}
        mode="create"
        attributeDefinitions={[
          {
            ...fineness,
            excludedCategoryIds: [excluded.id],
          },
        ]}
      />,
    );

    fireEvent.click(screen.getByLabelText(child.name));
    expect(screen.getByLabelText(/عیار نقره/)).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText(child.name));
    fireEvent.click(screen.getByLabelText(excluded.name));
    expect(screen.queryByLabelText(/عیار نقره/)).not.toBeInTheDocument();
  });

  it('keeps entered values during category review and submits one structured value', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(new Response(JSON.stringify({ id: 'product-1' }), { status: 201 }));
    vi.stubGlobal('fetch', fetchMock);
    render(<ProductForm data={data} mode="create" attributeDefinitions={[fineness]} />);

    fireEvent.click(screen.getByLabelText('انگشتر'));
    fireEvent.change(screen.getByLabelText(/عیار نقره/), { target: { value: '۹۲۵' } });
    fireEvent.click(screen.getByLabelText('انگشتر'));
    expect(screen.getByLabelText('انگشتر')).toBeChecked();
    expect(screen.getByLabelText(/عیار نقره/)).toHaveValue('۹۲۵');
    fireEvent.click(screen.getByRole('button', { name: 'تأیید تغییر دسته' }));
    expect(screen.queryByLabelText(/عیار نقره/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByLabelText('انگشتر'));
    expect(screen.getByLabelText(/عیار نقره/)).toHaveValue('۹۲۵');

    fireEvent.change(screen.getByLabelText(/نام محصول/), { target: { value: 'انگشتر نقره' } });
    fireEvent.change(screen.getByLabelText(/اسلاگ محصول/), { target: { value: 'silver-ring' } });
    fireEvent.change(screen.getByLabelText('قیمت فروش پیش‌فرض'), { target: { value: '1800000' } });
    fireEvent.change(screen.getByLabelText(/SKU تنوع ۱/), { target: { value: 'RING-001' } });
    selectProductKind('JEWELRY');
    fireEvent.click(screen.getByRole('button', { name: 'ساخت محصول' }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(JSON.parse(String(init.body))).toMatchObject({
      attributes: [],
      typedAttributes: [
        {
          code: fineness.code,
          definitionVersion: 1,
          expectedRevision: 0,
          value: { number: 925, unit: 'PER_MILLE' },
        },
      ],
    });
  });

  it('requires an explicit action to map supplier text and retains its original value', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(new Response(JSON.stringify({ id: 'product-1' }), { status: 201 }));
    vi.stubGlobal('fetch', fetchMock);
    const draft = {
      ...importDraft,
      catalogCategoryId: data.categories[0]!.id,
      imageUrls: [],
      attributes: [{ key: 'عيار نقره', value: 'استرلینگ' }],
    };
    render(
      <ProductForm
        data={data}
        mode="create"
        importDraft={draft}
        attributeDefinitions={[
          {
            ...fineness,
            legacyMappings: [
              { legacyValue: 'استرلینگ', value: { number: 925, unit: 'PER_MILLE' } },
            ],
          },
        ]}
      />,
    );
    expect(screen.getByLabelText(/عیار نقره/)).toHaveValue('');
    fireEvent.click(screen.getByRole('button', { name: 'اعمال نگاشت تأییدشدهٔ عیار نقره' }));
    expect(screen.getByLabelText(/عیار نقره/)).toHaveValue('925');
    fireEvent.change(screen.getByLabelText('قیمت فروش پیش‌فرض'), { target: { value: '1800000' } });
    selectProductKind('JEWELRY');
    fireEvent.click(screen.getByRole('button', { name: 'ساخت محصول' }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(JSON.parse(String(init.body))).toMatchObject({
      attributes: [{ key: 'عيار نقره', value: 'استرلینگ', sortOrder: 1 }],
      typedAttributes: [
        {
          code: fineness.code,
          definitionVersion: 1,
          expectedRevision: 0,
          legacyValue: 'استرلینگ',
        },
      ],
    });
  });

  it('preselects the mapped internal category for a supplier draft', () => {
    render(
      <ProductForm
        data={data}
        mode="create"
        importDraft={{ ...importDraft, catalogCategoryId: data.categories[0]!.id }}
      />,
    );

    expect(screen.getByLabelText('انگشتر')).toBeChecked();
  });

  it('prefills a supplier draft and links it when creating the catalog product', async () => {
    const fetchMock = vi
      .fn()
      .mockImplementationOnce(stagedImageResponse)
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ id: 'product-1' }), {
          status: 201,
          headers: { 'Content-Type': 'application/json' },
        }),
      );
    vi.stubGlobal('fetch', fetchMock);
    render(<ProductForm data={data} mode="create" importDraft={importDraft} />);

    expect(screen.getByLabelText(/نام محصول/)).toHaveValue('دستبند نقره رودیوم');
    expect(screen.getByLabelText(/اسلاگ محصول/)).toHaveValue('bsj-10611820');
    expect(screen.getByLabelText(/SKU تنوع ۱/)).toHaveValue('');
    expect(screen.getByText('10611820', { exact: true })).toBeVisible();
    expect(screen.getByLabelText(/وزن تنوع ۱/)).toHaveValue('13.78');
    expect(screen.getByText(/۲۴۶۳۸۰۰۰ تومان/)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('قیمت فروش پیش‌فرض'), {
      target: { value: '۳۰٬۰۰۰٬۰۰۰' },
    });
    selectProductKind('JEWELRY');
    fireEvent.click(screen.getByRole('button', { name: 'ساخت و افزودن محصول بعدی' }));

    await waitFor(() =>
      expect(router.push).toHaveBeenCalledWith('/products/new?template=raw&after=product-1'),
    );
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const [stagePath, supplier] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(stagePath).toMatch(/^\/api\/catalog\/image-uploads\//u);
    expect(JSON.parse(String(supplier.body))).toEqual({
      draftId: importDraft.id,
      index: 0,
      sourceImageUrl: importDraft.imageUrls[0],
    });
    const [, init] = fetchMock.mock.calls[1] as [string, RequestInit];
    expect(JSON.parse(String(init.body))).toMatchObject({
      supplierImportDraftId: importDraft.id,
      kind: 'JEWELRY',
      name: importDraft.title,
      salePriceToman: 30_000_000,
      attributes: [{ key: 'نوع آبکاری', value: 'رودیوم', sortOrder: 1 }],
      mediaSessionId: stagePath.split('/').at(-2),
      media: [{ mediaId: stagePath.split('/').at(-1), staged: true, isPrimary: true }],
    });
    expect(JSON.parse(String(init.body)).variants[0]).not.toHaveProperty('sku');
  });

  it('previews an automatic SKU and retries the same POST without uploading media again', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ skus: ['HJ-AAAAAAAAAAAA'] }), { status: 201 }),
      )
      .mockImplementationOnce(stagedImageResponse)
      .mockRejectedValueOnce(new TypeError('response lost'))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ id: 'replayed-product' }), { status: 201 }),
      );
    vi.stubGlobal('fetch', fetchMock);
    render(<ProductForm data={data} mode="create" />);
    fireEvent.change(screen.getByLabelText(/نام محصول/), { target: { value: 'انگشتر نقره' } });
    fireEvent.change(screen.getByLabelText(/اسلاگ محصول/), { target: { value: 'auto-ring' } });
    fireEvent.change(screen.getByLabelText('قیمت فروش پیش‌فرض'), { target: { value: '4500000' } });
    selectProductKind('JEWELRY');
    fireEvent.click(screen.getByRole('button', { name: 'پیش‌نمایش SKUهای خودکار' }));
    expect(await screen.findByText('HJ-AAAAAAAAAAAA')).toBeVisible();
    expect(screen.getByLabelText(/SKU تنوع ۱/)).toHaveValue('');
    fireEvent.change(screen.getByLabelText('انتخاب تصاویر محصول از دستگاه'), {
      target: { files: [new File(['front'], 'front.webp', { type: 'image/webp' })] },
    });
    fireEvent.click(screen.getByRole('button', { name: 'ساخت محصول' }));
    const retry = await screen.findByRole('button', { name: 'پیگیری همان ثبت' });
    fireEvent.change(screen.getByLabelText(/نام محصول/), { target: { value: 'نام ویرایش‌شده' } });
    fireEvent.click(retry);
    await waitFor(() => expect(router.push).toHaveBeenCalledWith('/variants/replayed-product'));
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      '/api/catalog/variant-sku-suggestions',
      expect.stringMatching(/^\/api\/catalog\/image-uploads\//u),
      '/api/catalog/products',
      '/api/catalog/products',
    ]);
    const first = fetchMock.mock.calls[2]![1].body;
    expect(fetchMock.mock.calls[3]![1].body).toBe(first);
    expect(JSON.parse(first)).toMatchObject({
      name: 'انگشتر نقره',
      idempotencyKey: expect.any(String),
      variants: [{ skuSuggestion: 'HJ-AAAAAAAAAAAA' }],
      media: [{ mediaId: fetchMock.mock.calls[1]![0].split('/').at(-1), staged: true }],
    });
  });

  it('retains the selection and reuses a completed upload when another image fails', async () => {
    const fetchMock = vi
      .fn()
      .mockImplementationOnce(stagedImageResponse)
      .mockResolvedValueOnce(
        Response.json({ message: 'خطای بارگذاری تصویر کناری' }, { status: 400 }),
      )
      .mockImplementationOnce(stagedImageResponse)
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ id: 'product-1' }), {
          status: 201,
          headers: { 'Content-Type': 'application/json' },
        }),
      );
    vi.stubGlobal('fetch', fetchMock);
    render(<ProductForm data={data} mode="create" />);

    fireEvent.change(screen.getByLabelText(/نام محصول/), { target: { value: 'انگشتر نقره' } });
    fireEvent.change(screen.getByLabelText(/اسلاگ محصول/), { target: { value: 'silver-ring' } });
    fireEvent.change(screen.getByLabelText('قیمت فروش پیش‌فرض'), {
      target: { value: '۴٬۵۰۰٬۰۰۰' },
    });
    fireEvent.change(screen.getByLabelText(/SKU تنوع ۱/), { target: { value: 'RING-001' } });
    const front = new File(['front'], 'front.webp', { type: 'image/webp' });
    const side = new File(['side'], 'side.png', { type: 'image/png' });
    fireEvent.change(screen.getByLabelText('انتخاب تصاویر محصول از دستگاه'), {
      target: { files: [front, side] },
    });
    fireEvent.click(screen.getByRole('button', { name: 'نمایش بزرگ front.webp' }));
    fireEvent.change(screen.getByLabelText('متن جایگزین'), {
      target: { value: 'نمای روبه‌روی انگشتر' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'بستن پیش‌نمایش' }));
    fireEvent.change(screen.getByLabelText(/نام محصول/), {
      target: { value: 'انگشتر نقرهٔ تازه' },
    });
    selectProductKind('JEWELRY');
    fireEvent.click(screen.getByRole('button', { name: 'ساخت محصول' }));

    expect(await screen.findByText('خطای بارگذاری تصویر کناری')).toBeVisible();
    expect(screen.getByText('۲ از ۱۲ تصویر')).toBeVisible();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    fireEvent.click(screen.getByRole('button', { name: 'تلاش دوباره برای side.png' }));
    await waitFor(() => expect(screen.getAllByText('آمادهٔ ذخیره')).toHaveLength(2));
    fireEvent.click(screen.getByRole('button', { name: 'ساخت محصول' }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(4));
    const firstPath = fetchMock.mock.calls[0]![0] as string;
    const secondPath = fetchMock.mock.calls[1]![0] as string;
    expect(firstPath).toMatch(/^\/api\/catalog\/image-uploads\//u);
    expect(secondPath).not.toBe(firstPath);
    expect(fetchMock.mock.calls[2]?.[0]).toBe(secondPath);
    expect((fetchMock.mock.calls[2]![1].body as FormData).get('file')).toMatchObject({
      name: 'side.png',
    });
    const [path, init] = fetchMock.mock.calls[3] as [string, RequestInit];
    expect(path).toBe('/api/catalog/products');
    expect(JSON.parse(String(init.body))).toMatchObject({
      media: [
        {
          mediaId: firstPath.split('/').at(-1),
          sortOrder: 0,
          isPrimary: true,
          altText: 'نمای روبه‌روی انگشتر',
        },
        {
          mediaId: secondPath.split('/').at(-1),
          sortOrder: 1,
          isPrimary: false,
          altText: 'انگشتر نقرهٔ تازه',
        },
      ],
    });
    expect(router.push).toHaveBeenCalledWith('/variants/product-1');
  });

  it('normalizes Persian price and weight digits before creating a product', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ id: 'product-1' }), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);
    render(<ProductForm data={data} mode="create" />);

    fireEvent.change(screen.getByLabelText(/نام محصول/), { target: { value: 'انگشتر نقره' } });
    fireEvent.change(screen.getByLabelText(/اسلاگ محصول/), { target: { value: 'silver-ring' } });
    fireEvent.change(screen.getByLabelText('قیمت فروش پیش‌فرض'), {
      target: { value: '۴٬۵۰۰٬۰۰۰' },
    });
    fireEvent.change(screen.getByLabelText(/SKU تنوع ۱/), { target: { value: 'RING-۰۰۱' } });
    fireEvent.change(screen.getByLabelText(/وزن تنوع ۱/), { target: { value: '۴٫۲۵' } });
    fireEvent.click(screen.getByLabelText('انگشتر'));
    selectProductKind('JEWELRY');
    fireEvent.click(screen.getByRole('button', { name: 'ساخت محصول' }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(JSON.parse(String(init.body))).toMatchObject({
      name: 'انگشتر نقره',
      salePriceToman: 4_500_000,
      categoryIds: ['10000000-0000-4000-8000-000000000001'],
      sizeMode: 'NONE',
      variants: [{ sku: 'RING-۰۰۱', weightGrams: 4.25 }],
    });
    expect(router.push).toHaveBeenCalledWith('/variants/product-1');
  });

  it('submits related and prioritized complement selections independently', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(
      new Response(JSON.stringify({ id: 'product-1' }), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);
    render(
      <ProductForm
        data={{
          ...data,
          products: [
            {
              id: 'related-1',
              name: 'گردنبند ماه',
              slug: 'moon-necklace',
              skus: ['NECK-001'],
              thumbnailUrl: 'https://media.hamidian.shop/moon-necklace.webp',
              thumbnailAlt: 'گردنبند ماه',
            },
            {
              id: 'related-2',
              name: 'دستبند خورشید',
              slug: 'sun-bracelet',
              skus: ['BRACE-002'],
              thumbnailUrl: null,
              thumbnailAlt: null,
            },
          ],
          relatedProductIds: [],
        }}
        mode="create"
      />,
    );

    expect(screen.queryByText('گردنبند ماه')).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('جست‌وجوی محصولات'), {
      target: { value: 'ماه' },
    });
    expect(screen.getByRole('img', { name: 'گردنبند ماه' })).toBeInTheDocument();
    expect(screen.getByText('NECK-001', { exact: false })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'افزودن گردنبند ماه به محصولات مرتبط' }));
    const complementSearch = screen.getByLabelText('جست‌وجوی محصولات مکمل');
    fireEvent.change(complementSearch, { target: { value: 'ماه' } });
    fireEvent.click(screen.getByRole('button', { name: 'افزودن گردنبند ماه به محصولات مکمل' }));
    fireEvent.change(complementSearch, { target: { value: 'خورشید' } });
    fireEvent.click(screen.getByRole('button', { name: 'افزودن دستبند خورشید به محصولات مکمل' }));
    fireEvent.click(screen.getByRole('button', { name: 'افزایش اولویت دستبند خورشید' }));

    fireEvent.change(screen.getByLabelText(/نام محصول/), { target: { value: 'انگشتر نقره' } });
    fireEvent.change(screen.getByLabelText(/اسلاگ محصول/), { target: { value: 'silver-ring' } });
    fireEvent.change(screen.getByLabelText('قیمت فروش پیش‌فرض'), {
      target: { value: '۴٬۵۰۰٬۰۰۰' },
    });
    fireEvent.change(screen.getByLabelText(/SKU تنوع ۱/), { target: { value: 'RING-001' } });
    selectProductKind('JEWELRY');
    fireEvent.click(screen.getByRole('button', { name: 'ساخت محصول' }));

    await waitFor(() => expect(router.push).toHaveBeenCalledWith('/variants/product-1'));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [path, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(path).toBe('/api/catalog/products');
    expect(JSON.parse(String(init.body))).toMatchObject({
      relatedProductIds: ['related-1'],
      complementProductIds: ['related-2', 'related-1'],
    });
  });

  it('distinguishes blank stock from zero and blocks invalid quantities before publishing', async () => {
    const fetchMock = vi.fn(async (path: string, init: RequestInit) => {
      if (path === '/api/catalog/products/publication-quality') {
        const { variants } = JSON.parse(String(init.body));
        const stock = variants[0].stockQuantity;
        const blockers =
          stock === undefined
            ? [
                {
                  code: 'stock',
                  target: 'stock',
                  variantId: variants[0].id,
                  message: 'موجودی این تنوع برای انتشار لازم است.',
                },
              ]
            : [];
        return Response.json({
          completed: stock === undefined ? 9 : 10,
          total: 10,
          percent: stock === undefined ? 90 : 100,
          blockers,
          warnings: [],
        });
      }
      return Response.json({ id: 'with-stock' }, { status: 201 });
    });
    vi.stubGlobal('fetch', fetchMock);
    const warehouse = {
      id: '10000000-0000-4000-8000-000000000240',
      code: 'STOCK',
      name: 'انبار فروشگاه',
      isDefault: true,
      isActive: true,
      createdAt: '',
      updatedAt: '',
    };
    render(<ProductForm data={data} mode="create" initialStockWarehouses={[warehouse]} />);

    selectProductKind('JEWELRY');
    fireEvent.change(screen.getByLabelText(/نام محصول/), { target: { value: 'انگشتر نقره' } });
    fireEvent.change(screen.getByLabelText(/اسلاگ محصول/), { target: { value: 'with-stock' } });
    fireEvent.change(screen.getByLabelText('قیمت فروش پیش‌فرض'), { target: { value: '۴۵۰۰۰۰۰' } });
    expect(screen.getByLabelText('انبار موجودی اولیهٔ تنوع ۱')).toHaveDisplayValue(
      'انبار فروشگاه (پیش‌فرض)',
    );
    const status = document.querySelector('select[name="status"]');
    if (!status) throw new Error('Missing product status form control');
    fireEvent.change(status, { target: { value: 'ACTIVE' } });
    const quantity = screen.getByLabelText('تعداد موجودی اولیهٔ تنوع ۱');
    const submit = screen.getByRole('button', { name: 'ساخت محصول' });

    expect(quantity).toHaveValue('');
    fireEvent.click(submit);
    const stockIssue = await screen.findByRole('link', {
      name: 'موجودی این تنوع برای انتشار لازم است.',
    });
    fireEvent.click(stockIssue);
    expect(quantity).toHaveFocus();
    fireEvent.change(quantity, { target: { value: '۱٫۵' } });
    fireEvent.click(submit);
    expect(
      await screen.findByRole('link', { name: 'موجودی این تنوع برای انتشار لازم است.' }),
    ).toBeVisible();
    expect(
      fetchMock.mock.calls.every(([path]) => path === '/api/catalog/products/publication-quality'),
    ).toBe(true);

    fireEvent.change(quantity, { target: { value: '۰' } });
    fireEvent.click(submit);
    fireEvent.click(await screen.findByRole('button', { name: 'تأیید و انتشار' }));
    await waitFor(() => expect(router.push).toHaveBeenCalledWith('/variants/with-stock'));
    expect(fetchMock.mock.calls.filter(([path]) => path === '/api/catalog/products')).toHaveLength(
      1,
    );
    const [, init] = fetchMock.mock.calls.at(-1)!;
    expect(JSON.parse(String(init.body))).toMatchObject({
      status: 'ACTIVE',
      idempotencyKey: expect.any(String),
      variants: [{ initialInventory: { warehouseId: warehouse.id, quantity: 0 } }],
    });
  });

  it('creates all product variants in one request', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ id: 'product-1' }), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);
    render(<ProductForm data={data} mode="create" />);

    fireEvent.change(screen.getByLabelText(/نام محصول/), { target: { value: 'گردنبند نقره' } });
    fireEvent.change(screen.getByLabelText(/اسلاگ محصول/), {
      target: { value: 'silver-necklace' },
    });
    fireEvent.change(screen.getByLabelText('قیمت فروش پیش‌فرض'), {
      target: { value: '۵٬۰۰۰٬۰۰۰' },
    });
    fireEvent.change(screen.getByLabelText(/SKU تنوع ۱/), { target: { value: 'NECKLACE-A' } });
    fireEvent.change(screen.getByLabelText(/نام تنوع ۱/), { target: { value: 'مدل نقره‌ای' } });
    fireEvent.click(screen.getByRole('button', { name: 'افزودن تنوع' }));
    fireEvent.change(screen.getByLabelText(/SKU تنوع ۲/), { target: { value: 'NECKLACE-B' } });
    fireEvent.change(screen.getByLabelText(/نام تنوع ۲/), { target: { value: 'مدل طلایی' } });
    selectProductKind('JEWELRY');
    fireEvent.click(screen.getByRole('button', { name: 'ساخت محصول' }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(JSON.parse(String(init.body)).variants).toEqual([
      { sku: 'NECKLACE-A', name: 'مدل نقره‌ای', salePriceToman: 5000000, isActive: true },
      { sku: 'NECKLACE-B', name: 'مدل طلایی', isActive: true },
    ]);
  });

  it('requires a price decision before reducing the draft to one variant', () => {
    render(<ProductForm data={data} mode="create" />);
    const cardPrice = screen.getByLabelText('قیمت فروش پیش‌فرض');
    fireEvent.change(cardPrice, { target: { value: '1800000' } });
    expect(screen.queryByLabelText('قیمت فروش تنوع ۱')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'افزودن تنوع' }));
    fireEvent.change(cardPrice, { target: { value: '2400000' } });
    const row = screen.getByRole('region', { name: 'تنوع ۲' });
    fireEvent.click(within(row).getByRole('button', { name: 'حذف تنوع' }));
    expect(screen.getAllByLabelText(/SKU تنوع/)).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: 'حذف و حفظ قیمت تنوع' }));
    expect(screen.getAllByLabelText(/SKU تنوع/)).toHaveLength(1);
    expect(screen.queryByLabelText('قیمت فروش تنوع ۱')).not.toBeInTheDocument();
    expect(cardPrice).toHaveValue('۱٬۸۰۰٬۰۰۰');
  });

  it('adds available sizes once and applies group data only to selected rows', async () => {
    const group = {
      id: 'group',
      name: 'سایز انگشتر',
      code: 'RING',
      selectionLabel: 'سایز',
      cartLabel: 'سایز',
      sortOrder: 1,
      active: true,
    };
    const sizes = ['52', '54', '56'].map((code) => ({
      id: 'size-' + code,
      code,
      label: code,
      groupId: group.id,
      sortOrder: 1,
      active: code !== '56',
      group,
    }));
    render(<ProductForm data={{ ...data, sizeGroups: [group], sizes }} mode="create" />);
    fireEvent.click(screen.getByText('ورود یکجای اطلاعات محصول'));
    fireEvent.change(screen.getByLabelText('متن کامل محصول'), {
      target: { value: 'PF/1\n[محصول]\nگروه سایز: RING' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'پیش‌نمایش اطلاعات محصول' }));
    fireEvent.click(screen.getByRole('button', { name: 'اعمال اطلاعات به فرم' }));
    expect(screen.queryByRole('checkbox', { name: 'انتخاب سایز 56' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('checkbox', { name: 'انتخاب سایز 52' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'انتخاب سایز 54' }));
    fireEvent.click(screen.getByRole('button', { name: 'افزودن سایزهای انتخاب‌شده' }));
    expect(screen.getAllByLabelText(/SKU تنوع/)).toHaveLength(2);
    expect(screen.getByRole('button', { name: 'افزودن سایزهای انتخاب‌شده' })).toBeDisabled();
    expect(screen.getByLabelText('طول تنوع ۱ به میلی‌متر')).toHaveValue('');
    fireEvent.change(screen.getByLabelText('وزن تنوع ۲ به گرم'), { target: { value: '۴٫۴' } });
    fireEvent.change(screen.getByLabelText('طول تنوع ۱ به میلی‌متر'), { target: { value: '۲۴' } });

    const controls = screen.getByText('اعمال گروهی مقادیر تنوع').closest('details')!;
    fireEvent.click(within(controls).getByText('اعمال گروهی مقادیر تنوع'));
    fireEvent.click(within(controls).getByRole('checkbox', { name: /انتخاب تنوع ۱/ }));
    fireEvent.change(within(controls).getByLabelText('وزن به گرم'), { target: { value: '۳٫۲۵' } });
    fireEvent.click(within(controls).getByRole('button', { name: 'پیش‌نمایش اعمال گروهی' }));
    expect(screen.getByLabelText('وزن تنوع ۱ به گرم')).toHaveValue('');
    fireEvent.click(within(controls).getByRole('button', { name: 'اعمال به ردیف‌های منتخب' }));
    expect(screen.getByLabelText('وزن تنوع ۱ به گرم')).toHaveValue('3.25');
    expect(screen.getByLabelText('طول تنوع ۱ به میلی‌متر')).toHaveValue('۲۴');
    expect(screen.getByLabelText('وزن تنوع ۲ به گرم')).toHaveValue('۴٫۴');
    expect(screen.getByLabelText('طول تنوع ۲ به میلی‌متر')).toHaveValue('');
  });

  it('adds, reorders and submits custom product attributes with explicit display order', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ id: 'product-1' }), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);
    render(<ProductForm data={data} mode="create" />);

    fireEvent.change(screen.getByLabelText(/نام محصول/), { target: { value: 'انگشتر نقره' } });
    fireEvent.change(screen.getByLabelText(/اسلاگ محصول/), { target: { value: 'silver-ring' } });
    fireEvent.change(screen.getByLabelText('قیمت فروش پیش‌فرض'), {
      target: { value: '۴٬۵۰۰٬۰۰۰' },
    });
    fireEvent.change(screen.getByLabelText(/SKU تنوع ۱/), { target: { value: 'RING-001' } });
    fireEvent.click(screen.getByRole('button', { name: 'افزودن ویژگی متنی' }));
    fireEvent.click(screen.getByRole('button', { name: 'افزودن ویژگی متنی' }));
    fireEvent.change(screen.getByLabelText(/کلید ویژگی ۱/), {
      target: { value: 'جنس نگین' },
    });
    fireEvent.change(screen.getByLabelText(/مقدار ویژگی ۱/), {
      target: { value: 'زیرکونیا' },
    });
    fireEvent.change(screen.getByLabelText(/کلید ویژگی ۲/), {
      target: { value: 'نوع آبکاری' },
    });
    fireEvent.change(screen.getByLabelText(/مقدار ویژگی ۲/), {
      target: { value: 'رودیوم' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'انتقال ویژگی ۲ به بالا' }));
    selectProductKind('JEWELRY');
    fireEvent.click(screen.getByRole('button', { name: 'ساخت محصول' }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(JSON.parse(String(init.body)).attributes).toEqual([
      { key: 'نوع آبکاری', value: 'رودیوم', sortOrder: 1 },
      { key: 'جنس نگین', value: 'زیرکونیا', sortOrder: 2 },
    ]);
  });

  it('previews partial changes, applies confirmed values once and submits through the shared product form', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(new Response(JSON.stringify({ id: 'quick-product' }), { status: 201 }));
    vi.stubGlobal('fetch', fetchMock);
    const recipient: AttributeDefinition = {
      ...fineness,
      code: 'gift-recipient',
      label: 'گیرنده هدیه',
      kind: 'MULTI_SELECT',
      unit: 'NONE',
      isRequired: false,
      legacyTextKeys: [],
      options: [
        { code: 'mother', label: 'مادر' },
        { code: 'friend', label: 'دوست' },
      ],
    };
    render(
      <ProductForm
        data={data}
        mode="create"
        attributeDefinitions={[fineness, recipient]}
        giftOptions={{
          enabled: true,
          options: {
            recipient: [
              { value: 'recipient:mother', label: 'مادر' },
              { value: 'recipient:friend', label: 'دوست' },
            ],
            occasion: [],
            style: [],
          },
        }}
      />,
    );
    fireEvent.click(screen.getByRole('checkbox', { name: 'انگشتر' }));
    fireEvent.change(screen.getByLabelText(/عیار نقره/), { target: { value: '۹۵۰' } });
    fireEvent.click(screen.getByRole('button', { name: 'افزودن ویژگی متنی' }));
    fireEvent.change(screen.getByLabelText(/کلید ویژگی ۱/), { target: { value: 'کیفیت ساخت' } });
    fireEvent.change(screen.getByLabelText(/مقدار ویژگی ۱/), { target: { value: 'دست‌ساز' } });
    fireEvent.click(screen.getByText('ورود سریع ویژگی‌ها'));
    const input = screen.getByLabelText('متن ویژگی‌ها');
    fireEvent.change(input, {
      target: {
        value:
          'عيار نقره： ٩۲5 در هزار\nگیرنده هدیه: دوست؛ مادر\nنحوه نگهداری: دور از رطوبت\nنوشته نامعتبر\nکیفیت ساخت:\nفرم حلقه‌ها: بیضی',
      },
    });
    const preview = screen.getByRole('button', { name: 'پیش‌نمایش تغییرات ویژگی‌ها' });
    fireEvent.click(preview);
    const result = () => within(screen.getByRole('region', { name: /پیش‌نمایش ۶ سطر/ }));
    expect(result().getByText(/سطر ۱.*جایگزینی/)).toBeInTheDocument();
    expect(result().getByText(/سطر ۳.*ناشناخته/)).toBeInTheDocument();
    expect(result().getByText(/سطر ۴.*ناسازگار/)).toBeInTheDocument();
    expect(result().getByText(/سطر ۵.*ناسازگار/)).toBeInTheDocument();
    expect(result().getByRole('checkbox', { name: 'تأیید جایگزینی' })).not.toBeChecked();
    const optionalText = () =>
      result().getAllByRole('checkbox', { name: 'ثبت به‌عنوان مشخصات متنی' });
    expect(optionalText()).toHaveLength(2);
    for (const checkbox of optionalText()) expect(checkbox).not.toBeChecked();
    expect(screen.getByLabelText(/عیار نقره/)).toHaveValue('۹۵۰');
    expect(screen.getByRole('checkbox', { name: 'مادر' })).not.toBeChecked();
    expect(fetchMock).not.toHaveBeenCalled();

    fireEvent.click(result().getByRole('checkbox', { name: /^انتخاب همهٔ مشخصات متنی/ }));
    for (const checkbox of optionalText()) expect(checkbox).toBeChecked();
    expect(result().getByRole('checkbox', { name: 'تأیید جایگزینی' })).not.toBeChecked();
    fireEvent.click(result().getByRole('checkbox', { name: 'تأیید جایگزینی' }));
    fireEvent.click(result().getByRole('button', { name: /اعمال موارد انتخاب‌شده به فرم/ }));
    expect(screen.getByLabelText(/عیار نقره/)).toHaveValue('925');
    expect(screen.getByRole('checkbox', { name: 'مادر' })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'دوست' })).toBeChecked();
    expect(screen.getByLabelText(/مقدار ویژگی ۱/)).toHaveValue('دست‌ساز');
    expect(screen.getByLabelText(/مقدار ویژگی ۲/)).toHaveValue('دور از رطوبت');
    expect(screen.getByLabelText(/مقدار ویژگی ۳/)).toHaveValue('بیضی');
    expect(fetchMock).not.toHaveBeenCalled();

    fireEvent.click(preview);
    expect(result().getAllByText(/بدون تغییر/)).toHaveLength(4);
    expect(result().getByRole('button', { name: /اعمال موارد انتخاب‌شده به فرم/ })).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/نام محصول/), { target: { value: 'انگشتر نقره' } });
    fireEvent.change(screen.getByLabelText(/اسلاگ محصول/), { target: { value: 'quick-ring' } });
    fireEvent.change(screen.getByLabelText(/SKU تنوع ۱/), { target: { value: 'QUICK-001' } });
    fireEvent.change(screen.getByLabelText('قیمت فروش پیش‌فرض'), { target: { value: '1800000' } });
    selectProductKind('JEWELRY');
    fireEvent.click(screen.getByRole('button', { name: 'ساخت محصول' }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    const payload = JSON.parse(String(init.body));
    expect(payload.attributes).toEqual([
      { key: 'کیفیت ساخت', value: 'دست‌ساز', sortOrder: 1 },
      { key: 'نحوه نگهداری', value: 'دور از رطوبت', sortOrder: 2 },
      { key: 'فرم حلقه‌ها', value: 'بیضی', sortOrder: 3 },
    ]);
    expect(payload.typedAttributes).toEqual([
      {
        code: fineness.code,
        definitionVersion: 1,
        expectedRevision: 0,
        value: { number: 925, unit: 'PER_MILLE' },
      },
      {
        code: recipient.code,
        definitionVersion: 1,
        expectedRevision: 0,
        value: { optionCodes: ['friend', 'mother'] },
      },
    ]);
  });

  it('invalidates outdated preview and blocks saving an applied value until the new version is reviewed', () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const form = (version: number) => (
      <ProductForm data={data} mode="create" attributeDefinitions={[{ ...fineness, version }]} />
    );
    const { rerender } = render(form(1));
    fireEvent.click(screen.getByRole('checkbox', { name: 'انگشتر' }));
    fireEvent.click(screen.getByText('ورود سریع ویژگی‌ها'));
    fireEvent.change(screen.getByLabelText('متن ویژگی‌ها'), {
      target: { value: 'عیار نقره: ۹۲۵' },
    });
    const preview = () =>
      fireEvent.click(screen.getByRole('button', { name: 'پیش‌نمایش تغییرات ویژگی‌ها' }));
    const apply = () =>
      fireEvent.click(screen.getByRole('button', { name: /اعمال موارد انتخاب‌شده به فرم/ }));
    preview();
    rerender(form(2));
    apply();
    expect(screen.getByText(/تعریف‌ها تغییر کرده‌اند/)).toBeInTheDocument();
    expect(screen.getByLabelText(/عیار نقره/)).toHaveValue('');

    preview();
    apply();
    rerender(form(3));
    fireEvent.change(screen.getByLabelText(/نام محصول/), { target: { value: 'انگشتر نقره' } });
    fireEvent.change(screen.getByLabelText(/اسلاگ محصول/), { target: { value: 'quick-ring' } });
    fireEvent.change(screen.getByLabelText(/SKU تنوع ۱/), { target: { value: 'QUICK-001' } });
    fireEvent.change(screen.getByLabelText('قیمت فروش پیش‌فرض'), { target: { value: '1800000' } });
    selectProductKind('JEWELRY');
    fireEvent.click(screen.getByRole('button', { name: 'ساخت محصول' }));
    expect(screen.getByText(/تعریف یا مقدار «عیار نقره» تغییر کرده است/)).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();

    preview();
    expect(screen.getByRole('checkbox', { name: 'تأیید جایگزینی' })).not.toBeChecked();
    fireEvent.click(screen.getByRole('checkbox', { name: 'تأیید جایگزینی' }));
    apply();
    expect(screen.getByText('۱ تغییر در فرم اعمال شد.')).toBeInTheDocument();
  });

  it('previews and applies PF/1 on the shared form and submits two sized variants once', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(new Response(JSON.stringify({ id: 'full-product' }), { status: 201 }));
    vi.stubGlobal('fetch', fetchMock);
    const group = {
      id: 'group',
      name: 'سایز انگشتر',
      code: 'RING',
      selectionLabel: 'سایز',
      cartLabel: 'سایز',
      sortOrder: 1,
      active: true,
    };
    const sizes = ['52', '54'].map((code) => ({
      id: 'size-' + code,
      code,
      label: code,
      groupId: group.id,
      sortOrder: 1,
      active: true,
      group,
    }));
    render(
      <ProductForm
        data={{ ...data, sizeGroups: [group], sizes }}
        mode="create"
        attributeDefinitions={[fineness]}
      />,
    );
    fireEvent.change(screen.getByLabelText(/نام محصول/), { target: { value: 'نام فعلی' } });
    fireEvent.click(screen.getByText('ورود یکجای اطلاعات محصول'));
    fireEvent.click(screen.getByText('نمونهٔ قابل کپی قالب PF/1'));
    expect((screen.getByLabelText('نمونهٔ قالب PF/1') as HTMLTextAreaElement).value).toMatch(
      /^PF\/1/u,
    );
    fireEvent.click(screen.getByText('پرامپت آمادهٔ هوش مصنوعی'));
    expect(
      (screen.getByLabelText('پرامپت قالب PF/1 برای هوش مصنوعی') as HTMLTextAreaElement).value,
    ).toContain('[تنوع variant-1]');
    const input = screen.getByLabelText('متن کامل محصول');
    fireEvent.change(input, {
      target: {
        value: [
          'PF/1',
          '[محصول]',
          'نوع کالا: زیورآلات',
          'نام: انگشتر آذر',
          'اسلاگ: azar-paste',
          'قیمت پیش‌فرض: ۱٬۸۰۰٬۰۰۰ تومان',
          'دسته‌ها: انگشتر',
          'گروه سایز: RING',
          '[توضیح کامل]',
          'خط اول: توضیح',
          '',
          'خط دوم',
          '[ویژگی‌ها]',
          'عیار نقره: ۹۲۵',
          'نحوه نگهداری: دور از رطوبت',
          '[تنوع ۵۲]',
          'SKU: AZAR-52',
          'وزن: ۳٫۸۰۰',
          'طول: ۲۴',
          'موجودی اولیه: 0',
          '[تنوع 54]',
          'SKU: AZAR-54',
          'قیمت فروش: 1950000',
          '[سئو]',
          'عنوان: انگشتر آذر',
        ].join('\n'),
      },
    });
    const preview = screen.getByRole('button', { name: 'پیش‌نمایش اطلاعات محصول' });
    fireEvent.click(preview);
    const result = () => within(screen.getByRole('region', { name: /پیش‌نمایش ورود یکجا/ }));
    const apply = () => result().getByRole('button', { name: 'اعمال اطلاعات به فرم' });
    expect(screen.getByLabelText(/نام محصول/)).toHaveValue('نام فعلی');
    expect(apply()).toBeDisabled();
    expect(result().getByText(/ثبت موجودی از مسیر دارای مجوز انبار/)).toBeInTheDocument();
    fireEvent.click(
      result().getByRole('checkbox', {
        name: 'جایگزینی مقادیر فعلی را طبق پیش‌نمایش تأیید می‌کنم',
      }),
    );
    fireEvent.click(result().getByRole('checkbox', { name: /^انتخاب همهٔ مشخصات متنی/ }));
    fireEvent.click(apply());
    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.getByLabelText(/نام محصول/)).toHaveValue('انگشتر آذر');
    expect(screen.getByLabelText(/اسلاگ محصول/)).toHaveValue('azar-paste');
    expect(screen.getByLabelText(/توضیحات کامل/)).toHaveValue('خط اول: توضیح\n\nخط دوم');
    expect(screen.getAllByLabelText(/SKU تنوع/)).toHaveLength(2);
    expect(screen.getByLabelText(/عنوان SEO/)).toHaveValue('انگشتر آذر');
    fireEvent.click(preview);
    expect(apply()).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: 'ساخت محصول' }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    const payload = JSON.parse(String(init.body));
    expect(url).toBe('/api/catalog/products');
    expect(payload).toMatchObject({
      kind: 'JEWELRY',
      status: 'DRAFT',
      slug: 'azar-paste',
      sizeMode: 'SIZED',
      salePriceToman: 1800000,
      seoTitle: 'انگشتر آذر',
      seoCanonicalPath: null,
      variants: [
        { sku: 'AZAR-52', sizeId: 'size-52', weightGrams: 3.8, lengthMm: 24 },
        { sku: 'AZAR-54', sizeId: 'size-54', salePriceToman: 1950000 },
      ],
      typedAttributes: [{ code: 'silver-fineness', value: { number: 925, unit: 'PER_MILLE' } }],
      attributes: [{ key: 'نحوه نگهداری', value: 'دور از رطوبت' }],
    });
    expect(payload.variants[0]).not.toHaveProperty('stock');
    expect(payload).not.toHaveProperty('media');
  });

  it('applies the calculated default price only explicitly and saves a single inherited price', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(new Response(JSON.stringify({ id: 'price-product' }), { status: 201 }));
    vi.stubGlobal('fetch', fetchMock);
    render(<ProductForm data={data} mode="create" />);
    const base = screen.getByLabelText('قیمت فروش پیش‌فرض');
    fireEvent.change(base, { target: { value: '۳۰۰۰۰۰۰' } });
    fireEvent.click(screen.getByText('ماشین‌حساب قیمت'));
    const weight = screen.getByLabelText('وزن مبنای قیمت به گرم');
    const rate = screen.getByLabelText('نرخ دستی هر گرم به تومان');
    const apply = screen.getByRole('button', { name: 'اعمال به قیمت پیش‌فرض' });
    fireEvent.change(weight, { target: { value: '۲۴٫۶۳۱۸' } });
    fireEvent.change(rate, { target: { value: '۱۹۰۰۰۰۰' } });
    expect(apply).toBeDisabled();
    fireEvent.change(weight, { target: { value: '۲۴٫۶۳' } });
    expect(screen.getByText(/نتیجهٔ محاسبه ۴۶٬۷۹۷٬۰۰۰ تومان/)).toBeVisible();
    expect(base).toHaveValue('۳٬۰۰۰٬۰۰۰');
    fireEvent.click(apply);
    expect(base).toHaveValue('۴۶٬۷۹۷٬۰۰۰');
    fireEvent.change(rate, { target: { value: '۲۰۰۰۰۰۰' } });
    expect(screen.getByText(/نتیجهٔ محاسبه ۴۹٬۲۶۰٬۰۰۰ تومان/)).toBeVisible();
    expect(base).toHaveValue('۴۶٬۷۹۷٬۰۰۰');
    expect(fetchMock).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText(/نام محصول/), { target: { value: 'انگشتر نقره' } });
    fireEvent.change(screen.getByLabelText(/اسلاگ محصول/), {
      target: { value: 'calculated-ring' },
    });
    selectProductKind('JEWELRY');
    fireEvent.click(screen.getByRole('button', { name: 'ساخت محصول' }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());
    const payload = JSON.parse(String(fetchMock.mock.calls[0]![1].body));
    expect(payload.salePriceToman).toBe(46_797_000);
    expect(payload.variants[0]).not.toHaveProperty('salePriceToman');
    expect(payload).not.toHaveProperty('rate');
  });

  it('requires a weight source on a multiple variant creation and leaves independent prices intact', () => {
    render(<ProductForm data={data} mode="create" />);
    fireEvent.change(screen.getByLabelText('قیمت فروش پیش‌فرض'), { target: { value: '1800000' } });
    fireEvent.click(screen.getByRole('button', { name: 'افزودن تنوع' }));
    const first = screen.getByLabelText('قیمت فروش تنوع ۱');
    const second = screen.getByLabelText('قیمت فروش تنوع ۲');
    fireEvent.change(second, { target: { value: '۲۲۰۰۰۰۰' } });
    fireEvent.click(screen.getByText('ماشین‌حساب قیمت'));
    const apply = screen.getByRole('button', { name: 'اعمال به قیمت پیش‌فرض' });
    fireEvent.change(screen.getByLabelText('نرخ دستی هر گرم به تومان'), {
      target: { value: '۱۹۰۰۰۰۰' },
    });
    expect(apply).toBeDisabled();
    choose('مبنای وزن', 'وزن دستی');
    fireEvent.change(screen.getByLabelText('وزن مبنای قیمت به گرم'), {
      target: { value: '۲۴٫۶۳' },
    });
    fireEvent.click(apply);
    expect(screen.getByLabelText('قیمت فروش پیش‌فرض')).toHaveValue('۴۶٬۷۹۷٬۰۰۰');
    expect(first).toHaveValue('۱٬۸۰۰٬۰۰۰');
    expect(second).toHaveValue('۲٬۲۰۰٬۰۰۰');
  });

  it('rejects product short descriptions longer than seven words', () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    render(<ProductForm data={data} mode="create" />);

    fireEvent.change(screen.getByLabelText(/نام محصول/), { target: { value: 'انگشتر نقره' } });
    fireEvent.change(screen.getByLabelText(/اسلاگ محصول/), { target: { value: 'silver-ring' } });
    fireEvent.change(screen.getByLabelText('توضیح کوتاه'), {
      target: { value: 'طراحی ظریف نقره با فرم مدرن برای استایل روزمره' },
    });
    fireEvent.change(screen.getByLabelText(/SKU تنوع ۱/), { target: { value: 'RING-001' } });
    selectProductKind('JEWELRY');
    fireEvent.click(screen.getByRole('button', { name: 'ساخت محصول' }));

    expect(screen.getByText('توضیح کوتاه محصول حداکثر باید ۷ واژه باشد.')).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects duplicate custom attribute keys before calling the API', () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    render(<ProductForm data={data} mode="create" />);

    fireEvent.change(screen.getByLabelText(/نام محصول/), { target: { value: 'انگشتر نقره' } });
    fireEvent.change(screen.getByLabelText(/اسلاگ محصول/), { target: { value: 'silver-ring' } });
    fireEvent.change(screen.getByLabelText(/SKU تنوع ۱/), { target: { value: 'RING-001' } });
    fireEvent.click(screen.getByRole('button', { name: 'افزودن ویژگی متنی' }));
    fireEvent.click(screen.getByRole('button', { name: 'افزودن ویژگی متنی' }));
    for (const input of screen.getAllByLabelText(/کلید ویژگی/)) {
      fireEvent.change(input, { target: { value: 'جنس نگین' } });
    }
    for (const input of screen.getAllByLabelText(/مقدار ویژگی/)) {
      fireEvent.change(input, { target: { value: 'زیرکونیا' } });
    }
    selectProductKind('JEWELRY');
    fireEvent.click(screen.getByRole('button', { name: 'ساخت محصول' }));

    expect(screen.getByText('کلید ویژگی‌های محصول نباید تکراری باشد.')).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
