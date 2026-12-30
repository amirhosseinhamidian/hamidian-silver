import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';

const HOST = '127.0.0.1';
const PORT = 4311;
const STOREFRONT_ORIGIN = 'http://localhost:4310';
const MOCK_API_ORIGIN = 'http://127.0.0.1:4311';
const ACCESS_TOKEN = 'e2e-access-token';
const OTP_CODE = '12345';
const PHONE = '09123456789';
const ADMIN_SMOKE = process.env.PLAYWRIGHT_UI_SMOKE === '1';
const ADMIN_TOKEN = 'e2e-admin-token';
const ADMIN_REPORTS_TOKEN = 'e2e-admin-reports-token';
const ADMIN_READ_TOKEN = 'e2e-admin-read-token';
const ADMIN_MARKETING_ID = '70000000-0000-4000-8000-000000000016';
const ADMIN_FESTIVAL_ID = '70000000-0000-4000-8000-000000000017';
const ADMIN_OPERATIONS_FESTIVAL_ID = '70000000-0000-4000-8000-000000000025';
const ADMIN_OPERATIONS_OFFER_ID = '70000000-0000-4000-8000-000000000026';
const ADMIN_LIVE_ID = '70000000-0000-4000-8000-000000000018';
const ADMIN_DRAFT_ID = '70000000-0000-4000-8000-000000000020';
const ADMIN_ENDED_ID = '70000000-0000-4000-8000-000000000021';
const salesWizardDrafts = new Map();
const festivalWizardDrafts = new Map();
const festivalMarketingDrafts = new Map();
const festivalPreset = {
  name: 'تم نمونه',
  theme: {
    background: '#18121e',
    surface: '#222230',
    foreground: '#fefefe',
    accent: '#ecacd5',
    decoration: 'NONE',
    motion: 'STILL',
  },
};
const festivalLibraryPresets = [
  { name: 'بلک فرایدی', theme: { ...festivalPreset.theme, decoration: 'LINES' } },
  {
    name: 'یلدا',
    theme: {
      ...festivalPreset.theme,
      background: '#fff3f5',
      surface: '#ffffff',
      foreground: '#37111a',
      decoration: 'DOTS',
    },
  },
  {
    name: 'نوروز',
    theme: {
      ...festivalPreset.theme,
      background: '#eff7ed',
      surface: '#ffffff',
      foreground: '#16372c',
      decoration: 'DOTS',
    },
  },
  {
    name: 'مناسبت ویژه',
    theme: {
      ...festivalPreset.theme,
      background: '#f6f3ee',
      surface: '#ffffff',
      foreground: '#2a2021',
    },
  },
];
const festivalLibraryThemes = new Map();
const salesWizardRules = new Map();
const salesWizardQuotas = new Map();
const salesWizardPages = new Map();
const wizardSize = '90000000-0000-4000-8000-000000000052';
const salesWizardProducts = Array.from({ length: 72 }, (_, index) => ({
  id: randomUUID(),
  slug: `wizard-ring-${index + 1}`,
  name: `انگشتر آزمون ${index + 1}`,
  defaultPriceToman: 500000,
  festivalPriceToman: null,
  quotaRemaining: null,
  availableQuantity: index % 2 === 0 ? 2 : 0,
  categories: ['انگشتر'],
  imageUrl: `${MOCK_API_ORIGIN}/media/silver-ring.png`,
  imageAlt: 'انگشتر نمونه',
  variantCount: 1,
  variantPreview: [{ sku: `WIZARD-RING-${index + 1}`, name: 'سایز ۵۲' }],
}));
const adminUser = {
  id: '80000000-0000-4000-8000-000000000002',
  phone: '09120000001',
  roles: ['ADMIN'],
  permissions: ['inventory.read', 'settings.read', 'settings.write'],
};
const adminReportsUser = {
  ...adminUser,
  phone: '09120000002',
  permissions: [
    ...adminUser.permissions,
    'finance.read',
    'orders.read',
    'cms.write',
    'orders.social.write',
    'finance.accounts.select',
  ],
};
const adminAccounts = [
  { token: ADMIN_TOKEN, user: adminUser },
  { token: ADMIN_REPORTS_TOKEN, user: adminReportsUser },
  {
    token: ADMIN_READ_TOKEN,
    user: { ...adminUser, phone: '09120000003', permissions: ['settings.read'] },
  },
  {
    token: 'e2e-market-rate-approver-token',
    user: { ...adminUser, phone: '09120000008', permissions: ['finance.read', 'finance.approve'] },
  },
  {
    token: 'e2e-social-intake-token',
    user: {
      ...adminReportsUser,
      phone: '09120000010',
      permissions: [...adminReportsUser.permissions, 'orders.status.write'],
    },
  },
  {
    token: 'e2e-order-planner-token',
    user: {
      ...adminUser,
      phone: '09120000004',
      permissions: ['orders.read', 'orders.status.write'],
    },
  },
  {
    token: 'e2e-order-workflow-token',
    user: {
      ...adminUser,
      phone: '09120000007',
      permissions: ['orders.read', 'orders.status.write', 'orders.tracking.write'],
    },
  },
];

const planningCardOrders = [
  {
    id: '30000000-0000-4000-8000-000000000027',
    orderNumber: 'HS-HG027-001',
    channel: 'WEBSITE',
    status: 'PROCESSING',
    priority: 'NORMAL',
    customer: 'مریم حسینی‌نیا',
    recipientName: 'سامان احمدوند',
    customerPhone: '+989123456789',
    createdAt: '2026-09-07T12:00:00.000Z',
    proposal: { supplyDay: '2026-09-08', dispatchDay: '2026-09-09' },
    plan: null,
    late: false,
    items: [
      {
        id: 'hg027-1',
        productName: 'انگشتر نقره با نگین طرح خورشید و پایهٔ دست‌ساز گالری',
        quantity: 2,
        sizeLabel: '۵۲',
        variantName: 'براق',
        imageUrl: STOREFRONT_ORIGIN + '/images/gift-finder/home/partner.webp',
      },
      {
        id: 'hg027-2',
        productName: 'گردنبند سفارشی',
        quantity: 1,
        sizeLabel: null,
        variantName: null,
        imageUrl: null,
      },
    ],
  },
  {
    id: '30000000-0000-4000-8000-000000000028',
    orderNumber: 'HS-HG027-002',
    channel: 'INSTAGRAM',
    status: 'PROCESSING',
    priority: 'URGENT',
    customer: null,
    recipientName: 'نگار رستمی',
    customerPhone: null,
    createdAt: '2026-09-07T12:05:00.000Z',
    proposal: null,
    plan: {
      revision: 1,
      supplyDay: '2026-09-08',
      dispatchDay: '2026-09-09',
      supplyOwnerId: null,
      dispatchOwnerId: null,
    },
    late: false,
    items: [
      {
        id: 'hg027-3',
        productName: 'دستبند سفارشی',
        quantity: 1,
        sizeLabel: null,
        variantName: 'مات',
        imageUrl: null,
      },
    ],
  },
];

function completionCardOrders(view, history) {
  return planningCardOrders.map((order, index) => {
    const supplied = view === 'dispatch' || history;
    const items =
      index === 0
        ? [
            ...order.items,
            {
              id: 'hg033-extra',
              productName: 'گوشواره قلم سوم',
              quantity: 1,
              sizeLabel: null,
              variantName: null,
              imageUrl: null,
            },
          ]
        : order.items;

    return {
      orderId: order.id,
      revision: 1,
      orderNumber: order.orderNumber.replace('HG027', 'HG033'),
      channel: order.channel,
      customer: order.customer,
      recipientName: order.recipientName,
      customerPhone: order.customerPhone,
      items,
      itemCount: items.reduce((total, item) => total + item.quantity, 0),
      status: history ? 'SHIPPED' : order.status,
      funding: history ? 'blocked' : 'settled',
      urgent: order.priority === 'URGENT',
      late: false,
      dueDay: '2026-09-08',
      ownerId: adminUser.id,
      suppliedAt: supplied ? '2026-09-07T12:15:00.000Z' : null,
      suppliedBy: supplied ? 'کاربر آزمایشی' : null,
      issueReason: null,
      followUpDay: null,
      dispatch: supplied && !history ? 'existing' : 'blocked',
      carrierName: supplied ? 'ارسال آزمایشی' : null,
      shippedAt: history ? '2026-09-07T12:30:00.000Z' : null,
    };
  });
}

const workflowOrderId = '30000000-0000-4000-8000-000000000033';
const workflowOrderNumber = 'HS-HG033-WORKFLOW';
let workflowStage = 'supply';

function workflowQueue(view, history) {
  const supplied = workflowStage !== 'supply';
  const closed = workflowStage === 'delivered' || workflowStage === 'handed-over';
  const sample = completionCardOrders(supplied ? 'dispatch' : 'supply', closed)[0];
  const row = {
    ...sample,
    orderId: workflowOrderId,
    orderNumber: workflowOrderNumber,
    revision: supplied ? 1 : 0,
    status: workflowStage === 'delivered' ? 'DELIVERED' : sample.status,
    dispatch:
      workflowStage === 'ready' ? 'ready' : workflowStage === 'supplied' ? 'manual' : 'blocked',
  };
  const visible = history
    ? closed
    : !closed &&
      (view === 'all' || (view === 'supply' && !supplied) || (view === 'dispatch' && supplied));
  return {
    today: '2026-09-07',
    page: 1,
    pageSize: 20,
    staff: [],
    history: [],
    stats: { supplyToday: 0, late: 0, urgent: 0, ready: 0 },
    orders: visible ? [row] : [],
    total: visible ? 1 : 0,
  };
}

function planningOrderOverview(order) {
  return {
    id: order.id,
    orderNumber: order.orderNumber,
    channel: order.channel,
    status: order.status,
    shippingPriority: order.priority,
    user: { id: order.id, firstName: order.customer, lastName: null, phone: order.customerPhone },
    shippingAddress: {
      recipientName: order.recipientName,
      phone: '09123456780',
      province: 'تهران',
      city: 'تهران',
      addressLine: 'نشانی آزمایشی',
      postalCode: '1234567890',
    },
    reservationExpiresAt: order.createdAt,
    createdAt: order.createdAt,
    updatedAt: order.createdAt,
    merchandiseTotalToman: 600_000,
    platingTotalToman: 0,
    discountTotalToman: 0,
    shippingTotalToman: 0,
    taxTotalToman: 0,
    grandTotalToman: 600_000,
    items: order.items.map((item) => ({
      id: item.id,
      source: 'MANUAL',
      productNameSnapshot: item.productName,
      sizeLabelSnapshot: item.sizeLabel,
      variantNameSnapshot: item.variantName,
      primaryMedia: item.imageUrl ? { url: item.imageUrl } : null,
      quantity: item.quantity,
      unitSalePriceToman: 200_000,
      unitPlatingPriceToman: 0,
      lineTotalToman: 200_000 * item.quantity,
    })),
    statusHistory: [],
  };
}
const ORDER_ID = '30000000-0000-4000-8000-000000000001';
const ATTEMPT_ID = '40000000-0000-4000-8000-000000000001';
const PRODUCT_ID = '10000000-0000-4000-8000-000000000001';
const VARIANT_ID = '20000000-0000-4000-8000-000000000001';
const ADDRESS_ID = '50000000-0000-4000-8000-000000000001';
const SHIPPING_CARRIER_ID = '90000000-0000-4000-8000-000000000001';
const CREATED_AT = '2026-09-11T08:00:00.000Z';
const PAID_AT = '2026-09-11T08:02:00.000Z';

let paymentConfirmed = false;
let walletPayment = null;
let orderCreatedAt = CREATED_AT;
let paymentConfirmedAt = PAID_AT;
let orderCreated = false;
let receiptSubmitted = false;
let apiUnavailable = false;
let catalogInteractionFixture = false;
let campaignPlacements = false;
let cartCampaignEnabled = false;
let campaignPlacementEndsAt = null;
let homepageGift = {};
let festivalHeader = null;

function mockFestivalHeaderPlacement(slot) {
  return festivalHeader?.state === 'active'
    ? {
        campaignId: festivalHeader.sameFestival ? 'festival-nowruz' : 'festival-header',
        name: 'جشنوارهٔ آزمایشی',
        message: 'پیشنهاد ویژهٔ جشنواره',
        ctaPath: slot === 'COUNTDOWN' ? '/products' : '/campaigns/festival-nowruz',
        ctaLabel: 'دیدن پیشنهادها',
        media: null,
        endsAt: festivalHeader.endsAt,
        countdownEndsAt: festivalHeader.countdownEndsAt,
        textColor: '#fff5dc',
        display: {
          title: 'پیشنهاد نوروز',
          backgroundColor: '#20162e',
          gradientColor: '#50385d',
          motion: 'EMPHASIS',
          icon: 'STAR',
          ctaStyle: 'SOLID',
          showCountdown: festivalHeader.showCountdown,
          textBackgroundColor: '#002244',
          textBackgroundOpacity: 0,
        },
      }
    : null;
}

const measuredStages = new Set();
const measurements = [];

const media = {
  url: `${MOCK_API_ORIGIN}/media/silver-ring.png`,
  altText: 'انگشتر نقره حمیدیان',
  width: 64,
  height: 64,
  mimeType: 'image/png',
};

const galleryImages = [
  {
    name: 'wide',
    altText: 'تصویر افقی آزمایشی',
    width: 80,
    height: 40,
    base64:
      'iVBORw0KGgoAAAANSUhEUgAAAFAAAAAoCAAAAABMCyLdAAAATUlEQVR4nO3TqQHAQACEQKq4/+u/ylQQh1yHGgeltj7m2uc+JZG9juwNZG8iewvZ28jeQfYusveQvYLsVbJe1st6WS/rZb2sl/Wy3n9+cfZRe+5r45QAAAAASUVORK5CYII=',
  },
  {
    name: 'tall',
    altText: 'تصویر عمودی آزمایشی',
    width: 40,
    height: 80,
    base64:
      'iVBORw0KGgoAAAANSUhEUgAAACgAAABQCAAAAABO5GgdAAAATUlEQVR4nO3RqRHAMADEQPVfrd/4QekgI55jAmJLqa2P+ax97mciv4X8NvI7yO8iv4L8KvJryK8jv4H8JiEMYQhDGMIQhjCEIQzhXwlfpkb3Eeozh04AAAAASUVORK5CYII=',
  },
];

function activeGiftFixtures() {
  if (homepageGift.noIdeas) return [];
  const presets = [
    {
      slug: 'mother',
      title: 'هدیه برای مادر',
      recipient: 'recipient:mother',
      occasion: 'birthday',
      category: 'rings',
      style: 'minimal',
      minToman: 600_000,
      maxToman: 900_000,
      media: { ...media, id: 'gift-fixture-image' },
    },
  ];
  if (!homepageGift.withIdeas) return presets;
  return [
    ...presets,
    { slug: 'partner', title: 'هدیه برای همسر', recipient: 'recipient:partner' },
    { slug: 'birthday', title: 'هدیهٔ تولد', occasion: 'birthday' },
    { slug: 'economical', title: 'هدیهٔ اقتصادی', maxToman: 1_000_000 },
    { slug: 'valentine', title: 'هدیهٔ ولنتاین', occasion: 'valentine' },
  ];
}

const product = {
  id: PRODUCT_ID,
  name: 'انگشتر نقره حمیدیان',
  slug: 'silver-ring',
  shortDescription: 'انگشتر نقره برای آزمون کامل فرایند خرید.',
  description: 'محصول کنترل‌شده تست E2E.',
  seoCanonicalPath: '/products/silver-ring',
  seoNoIndex: true,
  seoTitle: null,
  seoDescription: null,
  seoOgMedia: null,
  salePriceToman: 800_000,
  compareAtPriceToman: 1_000_000,
  sizeMode: 'NONE',
  brand: null,
  categories: [],
  primaryMedia: media,
  availableQuantity: 3,
  isAvailable: true,
  country: null,
  media: [media],
  variants: [
    {
      id: VARIANT_ID,
      name: null,
      weightGrams: 4.25,
      size: null,
      platingOptions: [],
      availableQuantity: 3,
      isAvailable: true,
    },
  ],
  attributes: [],
};

function festivalOfferProduct() {
  const endsAt = new Date(Date.now() + 3_600_000).toISOString();
  const campaign = { campaignId: 'festival-nowruz', name: 'جشنوارهٔ نوروز', endsAt };
  const offer = {
    ...campaign,
    conditions: [],
    minimumToman: null,
    countdownEndsAt: endsAt,
    price: {
      regularToman: 800_000,
      discountToman: 80_000,
      finalToman: 720_000,
      discountPercent: 10,
    },
  };
  return {
    ...product,
    id: '10000000-0000-4000-8000-000000000033',
    name: 'انگشتر پیشنهاد جشنواره',
    slug: 'festival-offer-ring',
    seoCanonicalPath: '/products/festival-offer-ring',
    compareAtPriceToman: null,
    variants: [
      {
        name: 'طرح دارای سهمیه',
        campaignOffer: offer,
        campaignQuota: { ...campaign, limit: 3, sold: 1, remaining: 2, exhausted: false },
      },
      {
        name: 'طرح سهمیه‌تمام',
        campaignOffer: null,
        campaignQuota: { ...campaign, limit: 3, sold: 3, remaining: 0, exhausted: true },
      },
      {
        name: 'طرح بدون موجودی',
        availableQuantity: 0,
        isAvailable: false,
        campaignOffer: null,
        campaignQuota: null,
      },
      {
        name: 'طرح کوپنی',
        campaignOffer: {
          ...offer,
          conditions: ['COUPON'],
          price: null,
          countdownEndsAt: null,
        },
        campaignQuota: null,
      },
    ].map((variant, index) => ({
      ...product.variants[0],
      id: `20000000-0000-4000-8000-00000000003${index}`,
      salePriceToman: 800_000,
      ...variant,
    })),
  };
}

const smokeWarehouse = {
  id: '60000000-0000-4000-8000-000000000001',
  code: 'SMOKE',
  name: 'انبار آزمایشی',
  isDefault: true,
  isActive: true,
  createdAt: CREATED_AT,
  updatedAt: CREATED_AT,
};

const smokeStock = [
  {
    inventoryId: '61000000-0000-4000-8000-000000000001',
    id: VARIANT_ID,
    sku: 'RING-52',
    name: 'سایز ۵۲',
    available: 2,
  },
  {
    inventoryId: '61000000-0000-4000-8000-000000000002',
    id: '20000000-0000-4000-8000-000000000002',
    sku: 'RING-54',
    name: 'سایز ۵۴',
    available: 5,
  },
].map(({ inventoryId, id, sku, name, available }) => ({
  inventoryId,
  warehouse: { id: smokeWarehouse.id },
  product: { id: product.id, name: product.name, slug: product.slug, status: 'ACTIVE' },
  variant: { id, sku, name },
  onHand: available,
  reserved: 0,
  available,
  lowStockThreshold: 3,
  isLowStock: available < 3,
  updatedAt: CREATED_AT,
}));

const seoProduct = {
  ...product,
  id: '10000000-0000-4000-8000-000000000002',
  slug: 'athena-gold-silver-chain-45cm-model-2',
  name: 'زنجیر نقره آتنا',
  seoCanonicalPath: null,
  seoNoIndex: false,
};

const catalogCategory = {
  id: 'a0000000-0000-4000-8000-000000000006',
  name: 'انگشتر',
  slug: 'rings',
  parentId: null,
  sortOrder: 1,
  hasProducts: true,
  activeProductCount: 1,
  activeSubtreeProductCount: 2,
};

const catalogChildCategory = {
  ...catalogCategory,
  id: 'a0000000-0000-4000-8000-000000000008',
  name: 'انگشتر زنانه',
  slug: 'women-rings',
  description: 'برای انتخاب انگشتر زنانه، پهنای حلقه و سایز مدلی را که راحت می‌پوشید مقایسه کنید.',
  seoTitle: 'راهنمای انتخاب انگشتر زنانه نقره',
  seoCanonicalPath: '/categories/women-rings',
  parentId: catalogCategory.id,
  activeSubtreeProductCount: 1,
};

const catalogBrand = {
  id: 'a0000000-0000-4000-8000-000000000007',
  name: 'برند نمونه',
  slug: 'sample',
  seoCanonicalPath: '/brands/sample',
};

const atelierBrand = { id: 'a0000000-0000-4000-8000-000000000009', name: 'آتلیه', slug: 'atelier' };
const soldOutProduct = {
  ...product,
  id: '10000000-0000-4000-8000-000000000003',
  name: 'انگشتر ناموجود نمونه',
  slug: 'sold-out-ring',
  seoCanonicalPath: null,
  seoNoIndex: false,
  brand: catalogBrand,
  categories: [catalogChildCategory],
  salePriceToman: 800_000,
  compareAtPriceToman: null,
  availableQuantity: 0,
  isAvailable: false,
  variants: [{ ...product.variants[0], availableQuantity: 0, isAvailable: false }],
};
const facetProducts = [
  {
    item: { ...product, brand: catalogBrand, categories: [catalogChildCategory] },
    weight: 4.25,
    audience: 'women',
    occasion: 'birthday',
    style: 'minimal',
    country: 'italy',
  },
  {
    item: {
      ...seoProduct,
      brand: atelierBrand,
      categories: [catalogCategory],
      salePriceToman: 1_200_000,
    },
    weight: 6.5,
    audience: 'men',
    occasion: 'anniversary',
    style: 'classic',
  },
  {
    item: { ...soldOutProduct, salePriceToman: null },
    weight: null,
    audience: 'women',
    occasion: 'birthday',
    style: 'minimal',
  },
];

const giftAttributeFixtures = [
  {
    key: 'occasion',
    code: 'gift-occasion',
    label: 'مناسبت',
    values: [
      { value: 'birthday', label: 'تولد' },
      { value: 'anniversary', label: 'سالگرد' },
    ],
  },
  {
    key: 'style',
    code: 'gift-style',
    label: 'سبک',
    values: [
      { value: 'minimal', label: 'مینیمال' },
      { value: 'classic', label: 'کلاسیک' },
    ],
  },
];

function facetedProducts(query) {
  const selectedCategories = query.categories?.length
    ? query.categories
    : [query.scopeCategory].filter(Boolean);
  const ringSizes = [
    { value: '52000000-0000-4000-8000-000000000001', label: '۵۲' },
    { value: '54000000-0000-4000-8000-000000000001', label: '۵۴' },
  ];
  const supportsSize =
    selectedCategories.length &&
    selectedCategories.every((slug) => ['rings', 'women-rings'].includes(slug));
  const productSizes = (item) =>
    item.slug === 'silver-ring'
      ? [ringSizes[0].value]
      : item.slug === seoProduct.slug
        ? [ringSizes[1].value]
        : [];
  const appliedDimensions = {
    sizeIds: supportsSize
      ? (query.sizeIds ?? []).filter((id) => ringSizes.some(({ value }) => value === id))
      : [],
    lengthsMm: [],
  };
  const matches = (omit) =>
    facetProducts.filter((record) => {
      const { item, weight, audience, country } = record;
      const categories = item.categories.map(({ slug }) => slug);
      if (categories.includes('women-rings')) categories.push('rings');
      if (query.scopeCategory && !categories.includes(query.scopeCategory)) return false;
      if (query.scopeBrand && query.scopeBrand !== item.brand.slug) return false;
      if (query.scopeCountry && query.scopeCountry !== country) return false;
      if (query.q && !item.name.includes(query.q)) return false;
      if (
        omit !== 'category' &&
        query.categories?.length &&
        !query.categories.some((value) => categories.includes(value))
      )
        return false;
      if (omit !== 'brand' && query.brands?.length && !query.brands.includes(item.brand.slug))
        return false;
      if (
        omit !== 'size' &&
        appliedDimensions.sizeIds.length &&
        !productSizes(item).some((size) => appliedDimensions.sizeIds.includes(size))
      )
        return false;
      if (
        omit !== 'availability' &&
        query.availability &&
        (query.availability === 'in-stock') !== item.isAvailable
      )
        return false;
      if (
        omit !== 'price' &&
        ((query.minPriceToman != null && (item.salePriceToman ?? 0) < query.minPriceToman) ||
          (query.maxPriceToman != null &&
            (item.salePriceToman == null || item.salePriceToman > query.maxPriceToman)))
      )
        return false;
      if (
        omit !== 'weight' &&
        ((query.minWeightGrams != null && (weight ?? 0) < query.minWeightGrams) ||
          (query.maxWeightGrams != null && (weight == null || weight > query.maxWeightGrams)))
      )
        return false;
      if (
        omit !== 'intended-for' &&
        query.attributes?.some(
          ({ code, values }) => code === 'intended-for' && !values?.includes(audience),
        )
      )
        return false;
      if (
        query.attributes?.some(({ code, values }) =>
          giftAttributeFixtures.some(
            (fixture) =>
              fixture.code === code && omit !== code && !values?.includes(record[fixture.key]),
          ),
        )
      )
        return false;
      return true;
    });
  const options = (values, records, applies) =>
    values.flatMap(({ value, label }) => {
      const count = records.filter((record) => applies(record, value)).length;
      return count ? [{ value, label, count }] : [];
    });
  const range = (records, value) => {
    const numbers = records.map(value).filter((item) => item != null);
    return numbers.length
      ? { min: Math.min(...numbers), max: Math.max(...numbers), count: numbers.length }
      : null;
  };
  const audience = options(
    [
      { value: 'women', label: 'بانوان' },
      { value: 'men', label: 'آقایان' },
    ],
    matches('intended-for'),
    (record, value) => record.audience === value,
  );
  const facets = {
    categories: options(
      [catalogCategory, catalogChildCategory].map(({ slug, name }) => ({
        value: slug,
        label: name,
      })),
      matches('category'),
      ({ item }, value) =>
        item.categories.some(
          ({ slug }) => slug === value || (value === 'rings' && slug === 'women-rings'),
        ),
    ),
    brands: options(
      [catalogBrand, atelierBrand].map(({ slug, name }) => ({ value: slug, label: name })),
      matches('brand'),
      ({ item }, value) => item.brand.slug === value,
    ),
    availability: options(
      [
        { value: 'in-stock', label: 'موجود' },
        { value: 'out-of-stock', label: 'ناموجود' },
      ],
      matches('availability'),
      ({ item }, value) => item.isAvailable === (value === 'in-stock'),
    ),
    sizes: supportsSize
      ? options(ringSizes, matches('size'), ({ item }, value) => productSizes(item).includes(value))
      : [],
    priceToman: range(matches('price'), ({ item }) => item.salePriceToman),
    weightGrams: range(matches('weight'), ({ weight }) => weight),
    lengthMm: null,
    lengths: [],
    attributes: audience.length
      ? [
          {
            code: 'intended-for',
            label: 'قابل استفاده برای',
            kind: 'MULTI_SELECT',
            unit: 'NONE',
            options: audience,
            range: null,
          },
        ]
      : [],
  };
  for (const fixture of giftAttributeFixtures) {
    const available = options(
      fixture.values,
      matches(fixture.code),
      (record, value) => record[fixture.key] === value,
    );
    if (available.length)
      facets.attributes.push({
        code: fixture.code,
        label: fixture.label,
        kind: 'SELECT',
        unit: 'NONE',
        options: available,
        range: null,
      });
  }
  const { page = 1, pageSize = 24 } = query;
  const items = matches().map(({ item }) =>
    query.sort === 'featured' && query.minPriceToman === 1 && item.slug === 'silver-ring'
      ? { ...item, defaultSalePriceToman: 1_200_000 }
      : item,
  );
  const ranking =
    query.sort === 'best-selling'
      ? { version: 1, requestedSort: 'best-selling', appliedSort: 'newest' }
      : undefined;
  // Preserve the two-page fixture used by catalog navigation tests.
  if (
    !query.facetPreview &&
    !appliedDimensions.sizeIds.length &&
    !query.q &&
    !query.scopeCountry &&
    !query.availability &&
    !query.categories?.length &&
    !query.brands?.length &&
    !query.attributes?.length &&
    query.minPriceToman == null &&
    query.maxPriceToman == null &&
    query.minWeightGrams == null &&
    query.maxWeightGrams == null &&
    items.length > 1
  ) {
    return {
      items: page <= 2 ? items.slice(page - 1, page) : [],
      page,
      pageSize,
      total: pageSize + 1,
      totalPages: 2,
      facets,
      appliedDimensions,
      ...(ranking ? { ranking } : {}),
    };
  }
  if (query.sort === 'price-asc' || query.sort === 'price-desc') {
    const direction = query.sort === 'price-desc' ? -1 : 1;
    items.sort(
      (left, right) =>
        Number(right.isAvailable) - Number(left.isAvailable) ||
        ((left.salePriceToman ?? 0) - (right.salePriceToman ?? 0)) * direction,
    );
  }
  return {
    items: query.facetPreview ? [] : items.slice((page - 1) * pageSize, page * pageSize),
    page,
    pageSize,
    total: items.length,
    totalPages: Math.ceil(items.length / pageSize),
    facets,
    appliedDimensions,
    ...(ranking ? { ranking } : {}),
  };
}

const guideTopic = {
  id: 'a0000000-0000-4000-8000-000000000001',
  name: 'نگهداری نقره',
  slug: 'silver-care',
  description: 'پاسخ‌های کاربردی برای مراقبت بهتر از نقره',
  coverMedia: null,
};

const guideSummary = {
  id: 'a0000000-0000-4000-8000-000000000002',
  title: 'راهنمای نگهداری نقره',
  slug: 'silver-care',
  eyebrow: 'مراقبت روزمره',
  excerpt: 'روش‌های ساده و امن برای تمیز نگه‌داشتن زیورآلات نقره.',
  format: 'CARE_GUIDE',
  status: 'PUBLISHED',
  heroMedia: null,
  cardMedia: null,
  seoCanonicalPath: '/guide/silver-care',
  seoNoIndex: false,
  seoOgMedia: null,
  readingTimeMinutes: 4,
  isFeatured: true,
  blockCount: 2,
  publishedAt: CREATED_AT,
  topics: [guideTopic],
  version: 1,
  updatedAt: PAID_AT,
};

const relatedGuideSummary = {
  ...guideSummary,
  id: 'a0000000-0000-4000-8000-000000000003',
  title: 'چطور نقره اصل را تشخیص دهیم؟',
  slug: 'recognize-real-silver',
  eyebrow: 'پاسخ روشن',
  format: 'ANSWER',
  isFeatured: false,
};

const guideArticle = {
  ...guideSummary,
  heroMobileMedia: null,
  productRecommendationMode: 'MANUAL',
  seoTitle: null,
  seoDescription: null,
  searchKeywords: ['نگهداری نقره', 'تمیز کردن نقره'],
  blocks: [
    {
      id: 'a0000000-0000-4000-8000-000000000004',
      type: 'LEAD',
      variant: null,
      anchorId: 'summary',
      primaryMedia: null,
      content: {
        heading: 'چرا مراقبت درست مهم است؟',
        body: 'با چند عادت ساده می‌توان درخشش نقره را برای مدت بیشتری حفظ کرد.',
      },
      sortOrder: 0,
    },
    {
      id: 'a0000000-0000-4000-8000-000000000005',
      type: 'FAQ',
      variant: 'accordion',
      anchorId: 'questions',
      primaryMedia: null,
      content: {
        heading: 'پرسش‌های رایج',
        items: [{ question: 'نقره را کجا نگهداری کنیم؟', answer: 'در محیط خشک و دور از رطوبت.' }],
      },
      sortOrder: 1,
    },
  ],
  relatedProducts: [
    {
      id: product.id,
      name: product.name,
      slug: product.slug,
      shortDescription: product.shortDescription,
      salePriceToman: product.salePriceToman,
      primaryMedia: product.primaryMedia,
    },
  ],
  relatedCategories: [catalogCategory],
  relatedBrands: [catalogBrand],
  relatedArticles: [relatedGuideSummary],
  createdAt: CREATED_AT,
};

const address = {
  id: ADDRESS_ID,
  title: 'خانه',
  recipientName: 'خریدار آزمایشی',
  phone: PHONE,
  province: 'تهران',
  city: 'تهران',
  addressLine: 'خیابان آزمایش، پلاک ۱',
  postalCode: '1234567890',
  isDefault: true,
  createdAt: CREATED_AT,
  updatedAt: CREATED_AT,
};

function order() {
  const status = paymentConfirmed
    ? 'PAID'
    : walletPayment && walletPayment !== 'pending'
      ? 'EXPIRED'
      : 'PENDING_PAYMENT';
  return {
    id: ORDER_ID,
    orderNumber: 'HS-E2E-1001',
    status,
    trackingCode: null,
    paidAt: paymentConfirmed ? paymentConfirmedAt : null,
    cancelledAt: null,
    deliveredAt: null,
    merchandiseTotalToman: 800_000,
    platingTotalToman: 0,
    discountTotalToman: 0,
    shippingTotalToman: 0,
    taxTotalToman: 0,
    grandTotalToman: walletPayment ? 780_000 : 800_000,
    ...(walletPayment ? { walletAppliedToman: 20_000 } : {}),
    returnAuthorized: false,
    reservationExpiresAt: '2026-09-11T08:30:00.000Z',
    createdAt: orderCreatedAt,
    updatedAt: paymentConfirmed ? paymentConfirmedAt : orderCreatedAt,
    payment: walletPayment
      ? {
          status:
            walletPayment === 'reconciliation'
              ? 'RECONCILIATION_REQUIRED'
              : walletPayment === 'expired'
                ? 'CANCELLED'
                : 'PENDING',
          method: 'PAYMENT_GATEWAY',
          receiptAvailable: false,
        }
      : receiptSubmitted
        ? {
            status: paymentConfirmed ? 'PAID' : 'AWAITING_REVIEW',
            method: 'CARD_TO_CARD',
            receiptAvailable: true,
            receiptOriginalName: 'receipt.png',
            receiptUploadedAt: PAID_AT,
          }
        : null,
    items: [
      {
        id: '60000000-0000-4000-8000-000000000001',
        variantId: VARIANT_ID,
        quantity: 1,
        productNameSnapshot: product.name,
        productSlug: product.slug,
        skuSnapshot: 'RING-E2E-001',
        primaryMedia: media,
        variantNameSnapshot: null,
        sizeLabelSnapshot: null,
        platingType: null,
        platingWeightGrams: null,
        platingRateToman: null,
        platingLeadTimeDays: null,
        unitWeightGrams: '4.25',
        unitSalePriceToman: 800_000,
        unitPlatingPriceToman: 0,
        lineTotalToman: 800_000,
        returnableQuantity: 0,
        createdAt: CREATED_AT,
      },
    ],
    shippingAddress: {
      recipientName: address.recipientName,
      phone: address.phone,
      province: address.province,
      city: address.city,
      addressLine: address.addressLine,
      postalCode: address.postalCode,
    },
    statusHistory: paymentConfirmed
      ? [
          { fromStatus: null, toStatus: 'PENDING_PAYMENT', createdAt: orderCreatedAt },
          { fromStatus: 'PENDING_PAYMENT', toStatus: 'PAID', createdAt: paymentConfirmedAt },
        ]
      : [{ fromStatus: null, toStatus: 'PENDING_PAYMENT', createdAt: orderCreatedAt }],
  };
}

function json(response, status, payload) {
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  response.end(JSON.stringify(payload));
}

async function body(request) {
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  if (!chunks.length) return {};
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

function wizardPricePreview(campaign, input) {
  const rule = input.draft ?? salesWizardRules.get(campaign.id);
  const selected = input.productSlugs.map((slug) =>
    salesWizardProducts.find((item) => item.slug === slug),
  );
  const prices = new Map(
    (rule?.v2Policy?.specialPrices ?? []).map((entry) => [entry.productId, entry]),
  );
  if (input.adjustment) {
    const { kind, value } = input.adjustment;
    const priceToman =
      600_000 - (kind === 'PERCENT' ? Math.floor((600_000 * value) / 10_000) : value);
    for (const product of selected)
      prices.set(product.id, { productId: product.id, variantId: null, priceToman });
  }
  return {
    items: selected.map((product) => {
      const specialPriceToman = prices.get(product.id)?.priceToman ?? null;
      const conditions = [
        ...(rule?.couponCode ? ['COUPON'] : []),
        ...(rule?.minSubtotalToman ? ['MINIMUM'] : []),
      ];
      return {
        productId: product.id,
        slug: product.slug,
        name: product.name,
        inScope: true,
        prices: [
          {
            variantId: null,
            label: 'قیمت پیش‌فرض',
            active: true,
            regularToman: 500_000,
            campaignBasePriceToman: 600_000,
            ...(specialPriceToman ? { specialPriceToman, specialPriceStatus: 'VALID' } : {}),
            offer: specialPriceToman
              ? {
                  campaignId: campaign.id,
                  name: campaign.name,
                  endsAt: campaign.endsAt,
                  conditions,
                  minimumToman: rule?.minSubtotalToman || null,
                  price: conditions.length
                    ? null
                    : {
                        regularToman: 500_000,
                        discountToman: 500_000 - specialPriceToman,
                        discountPercent: (500_000 - specialPriceToman) / 5_000,
                        finalToman: specialPriceToman,
                      },
                }
              : null,
          },
        ],
      };
    }),
    ...(input.adjustment ? { specialPrices: [...prices.values()] } : {}),
  };
}

function wizardQuota(campaignId, slug, variantId) {
  const key = `${campaignId}/${slug}/${variantId ?? ''}`;
  if (salesWizardQuotas.has(key)) return salesWizardQuotas.get(key);
  const product = salesWizardProducts.find((item) => item.slug === slug);
  return {
    slug,
    variantId: variantId ?? null,
    name: product.name,
    mode: 'UNCONFIGURED',
    limit: 0,
    manualSold: 0,
    siteSold: 0,
    reserved: 0,
    remaining: 0,
    sellableStock: 8,
    revision: 0,
    variantOptions: [{ id: wizardSize, label: 'سایز ۵۲', active: true }],
  };
}

function authenticated(request) {
  return request.headers.authorization === `Bearer ${ACCESS_TOKEN}`;
}

function requireAuthentication(request, response) {
  if (authenticated(request)) return true;
  json(response, 401, { message: 'Authentication required.' });
  return false;
}

function gateway(response, attemptId) {
  const callback = new URL(`/api/payment/callback/${attemptId}`, STOREFRONT_ORIGIN);
  callback.searchParams.set('Authority', 'E2E-AUTHORITY');
  callback.searchParams.set('Status', 'OK');

  response.writeHead(200, {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  response.end(`<!doctype html>
<html lang="fa" dir="rtl">
  <head><meta charset="utf-8"><title>درگاه آزمایشی پرداخت</title></head>
  <body>
    <main>
      <h1>درگاه آزمایشی پرداخت</h1>
      <p>این صفحه فقط در تست محلی Playwright اجرا می‌شود.</p>
      <a href="${callback.toString()}">تأیید پرداخت کم‌مبلغ</a>
    </main>
  </body>
</html>`);
}

async function handler(request, response) {
  const url = new URL(request.url ?? '/', MOCK_API_ORIGIN);
  const adminAccount =
    ADMIN_SMOKE &&
    adminAccounts.find(({ token }) => request.headers.authorization === `Bearer ${token}`);

  if (ADMIN_SMOKE && request.method === 'POST' && url.pathname === '/__e2e/order-workflow') {
    workflowStage = 'supply';
    return json(response, 200, {});
  }

  if (adminAccount?.token === 'e2e-order-workflow-token') {
    const shipmentPath = `/api/v1/shipping/orders/${workflowOrderId}`;
    const date = planningCardOrders[0].createdAt;
    const shipmentStatus = { ready: 'READY', 'handed-over': 'HANDED_OVER', delivered: 'DELIVERED' }[
      workflowStage
    ];
    if (request.method === 'GET' && url.pathname === '/api/v1/shipping/carriers/active')
      return json(response, 200, []);
    if (request.method === 'GET' && url.pathname === '/api/v1/operations/work-queue') {
      return json(response, 200, {
        generatedAt: date,
        type: null,
        state: null,
        totalMatched: 0,
        count: 0,
        items: [],
      });
    }
    if (request.method === 'GET' && url.pathname === '/api/v1/operations/work-queue/summary') {
      return json(response, 200, {
        generatedAt: date,
        total: 0,
        uniqueOrderCount: 0,
        ready: 0,
        blocked: 0,
        overdue: 0,
        reconciliationRequired: 0,
        platingPending: 0,
        platingInProgress: 0,
        platingOverdue: 0,
        platingCancelled: 0,
        shippingNotSelected: 0,
        shipmentReady: 0,
        shipmentInProgress: 0,
        shipmentStale: 0,
        shipmentReadyForHandoff: 0,
      });
    }
    if (
      request.method === 'GET' &&
      url.pathname === '/api/v1/orders' &&
      url.searchParams.get('orderId') === workflowOrderId
    ) {
      const row = workflowQueue('all', ['handed-over', 'delivered'].includes(workflowStage))
        .orders[0];
      const order = planningOrderOverview({
        ...planningCardOrders[0],
        id: workflowOrderId,
        orderNumber: workflowOrderNumber,
        status: row.status,
        items: row.items,
      });
      return json(response, 200, [
        {
          ...order,
          payment: {
            id: 'payment-hg033',
            status: 'PAID',
            amountToman: order.grandTotalToman,
            refundedAmountToman: 0,
            updatedAt: date,
            attempts: [],
          },
          shipment: shipmentStatus
            ? {
                id: 'shipment-hg033',
                provider: 'manual',
                providerServiceCode: 'manual-standard',
                providerServiceName: 'ارسال استاندارد',
                status: shipmentStatus,
                providerCreationState: 'CREATED',
                providerShipmentId: `manual:${workflowOrderId}`,
                shippingCostToman: 0,
                totalWeightGrams: 4,
                deliveryTypeSnapshot: 'POST',
                createdAt: date,
                updatedAt: date,
                statusHistory: [],
              }
            : null,
        },
      ]);
    }
    if (
      request.method === 'GET' &&
      url.pathname === '/api/v1/operations/orders/completion' &&
      (url.searchParams.get('q') === workflowOrderNumber ||
        url.searchParams.get('orderId') === workflowOrderId)
    ) {
      return json(
        response,
        200,
        workflowQueue(url.searchParams.get('view'), url.searchParams.get('state') === 'history'),
      );
    }
    if (
      request.method === 'PATCH' &&
      url.pathname === '/api/v1/operations/orders/completion/supply'
    ) {
      const input = await body(request);
      if (
        workflowStage !== 'supply' ||
        input.entries?.[0]?.orderId !== workflowOrderId ||
        input.entries[0].revision !== 0
      )
        return json(response, 409, {});
      workflowStage = 'supplied';
      return json(response, 200, { changed: 1 });
    }
    if (
      request.method === 'POST' &&
      url.pathname === `${shipmentPath}/manual` &&
      workflowStage === 'supplied'
    ) {
      workflowStage = 'ready';
      return json(response, 201, {});
    }
    if (request.method === 'POST' && url.pathname === `${shipmentPath}/dispatch`) {
      const input = await body(request);
      if (workflowStage !== 'ready' || input.revision !== 1) return json(response, 409, {});
      workflowStage = 'handed-over';
      return json(response, 200, { changed: 1 });
    }
    if (request.method === 'PATCH' && url.pathname === `${shipmentPath}/status`) {
      const input = await body(request);
      if (workflowStage !== 'handed-over' || input.status !== 'DELIVERED')
        return json(response, 409, {});
      workflowStage = 'delivered';
      return json(response, 200, {});
    }
  }

  if (
    adminAccount &&
    request.method === 'POST' &&
    url.pathname === '/api/v1/festival-themes/contrast'
  ) {
    const theme = await body(request);
    const issues =
      theme.foreground === theme.background
        ? [{ area: 'PAGE_TEXT', severity: 'BLOCKER' }]
        : theme.card?.border && theme.card.border === (theme.card?.surface ?? theme.surface)
          ? [{ area: 'CARD_BORDER', severity: 'WARNING' }]
          : [];
    return json(response, 200, { issues });
  }

  if (adminAccount && /^\/api\/v1\/festival-themes(\/(history|archive))?$/.test(url.pathname)) {
    if (request.method === 'GET') {
      if (url.pathname.endsWith('/history')) {
        const entry = festivalLibraryThemes.get(url.searchParams.get('name'));
        return entry
          ? json(response, 200, {
              template: entry.template,
              items: entry.history,
              page: 1,
              hasMore: false,
            })
          : json(response, 404, {});
      }
      const q = url.searchParams.get('q') ?? '';
      const archived = url.searchParams.get('status') === 'archived';
      return json(response, 200, {
        presets: archived ? [] : festivalLibraryPresets.filter(({ name }) => name.includes(q)),
        items: [...festivalLibraryThemes.values()]
          .map(({ template }) => template)
          .filter(({ name, archivedAt }) => name.includes(q) && Boolean(archivedAt) === archived),
        page: 1,
        hasMore: false,
      });
    }
    if (!adminAccount.user.permissions.includes('settings.write')) return json(response, 403, {});
    const { name, expectedVersion, expectedUpdatedAt, theme, description } = await body(request);
    if (festivalLibraryPresets.some((preset) => preset.name === name))
      return json(response, 400, {});
    const entry = festivalLibraryThemes.get(name);
    if (expectedVersion ? entry?.template.version !== expectedVersion : entry)
      return json(response, 409, {});
    const updatedAt = new Date().toISOString();
    if (request.method === 'DELETE') {
      if (entry.template.updatedAt !== expectedUpdatedAt) return json(response, 409, {});
      festivalLibraryThemes.delete(name);
      return json(response, 200, { name });
    }
    if (url.pathname.endsWith('/archive')) {
      entry.template = { ...entry.template, archivedAt: updatedAt, updatedAt };
      return json(response, 200, entry.template);
    }
    const version = (expectedVersion ?? 0) + 1;
    const template = { name, version, theme, description, updatedAt, archivedAt: null };
    const history = [
      { name, version, theme, description, createdAt: updatedAt },
      ...(entry?.history ?? []),
    ];
    festivalLibraryThemes.set(name, { template, history });
    return json(response, 200, template);
  }

  const wizardId = url.pathname.match(/^\/api\/v1\/(campaigns|promotions)\/([^/]+)$/)?.[2];
  const festivalPath = url.pathname.match(
    /^\/api\/v1\/(campaigns|promotions)\/([^/]+)(?:\/(landing|design|relationships))?$/,
  );
  const festivalDraft = festivalPath && festivalWizardDrafts.get(festivalPath[2]);
  if (adminAccount && festivalDraft) {
    const [, domain, , view] = festivalPath;
    const { campaign } = festivalDraft;
    const editor = () => ({ revision: campaign.revision, landing: festivalDraft.landing });
    const design = () => ({
      revision: campaign.revision,
      design: festivalDraft.design,
      media: [],
      history: [],
      presets: [festivalPreset],
    });
    if (request.method === 'GET') {
      if (domain === 'promotions') return json(response, 200, { rule: null });
      if (view === 'landing') return json(response, 200, editor());
      if (view === 'design') return json(response, 200, design());
      if (view === 'relationships') {
        const role = url.searchParams.get('role');
        const available = url.searchParams.get('selection') === 'available';
        const sales = [...salesWizardDrafts.values()].filter(
          (item) => item.salesFestivalId === campaign.id,
        );
        const marketing = [...festivalMarketingDrafts.values()].filter(
          (item) => item.marketing.relatedFestivalId === campaign.id,
        );
        const q = url.searchParams.get('q') ?? '';
        const items = available
          ? role === 'SALES'
            ? [...salesWizardDrafts.values()].filter(
                (item) => !item.salesFestivalId && item.status === 'DRAFT',
              )
            : []
          : role === 'SALES'
            ? sales
            : role === 'MARKETING'
              ? marketing
              : [...sales, ...marketing];
        return json(response, 200, {
          items: items
            .filter((item) => item.name.includes(q))
            .map((item) => ({
              ...item,
              relationships: available
                ? []
                : item.kind === 'MARKETING'
                  ? ['DIRECT_MARKETING']
                  : ['SALES_OFFER'],
            })),
          page: 1,
          hasMore: false,
          ...(!available
            ? {
                totals: {
                  salesBudgetToman: sales.reduce((total, item) => total + item.budgetToman, 0),
                  plannedMarketingCostToman: marketing.reduce(
                    (total, item) => total + item.budgetToman,
                    0,
                  ),
                },
              }
            : {}),
        });
      }
      return json(response, 200, campaign);
    }
    if (!adminAccount.user.permissions.includes('settings.write')) return json(response, 403, {});
    const { expectedRevision, festivalPage, ...input } = await body(request);
    if (expectedRevision !== campaign.revision)
      return json(response, 409, { message: 'The campaign changed. Reload it before submitting.' });
    campaign.revision += 1;
    if (view === 'landing') {
      festivalDraft.landing = input;
      return json(response, 200, editor());
    }
    if (view === 'design') {
      const { saveThemeAs, ...savedDesign } = input;
      if (saveThemeAs) {
        const updatedAt = new Date().toISOString();
        const template = {
          name: saveThemeAs,
          theme: savedDesign.theme,
          version: 1,
          description: null,
          archivedAt: null,
          updatedAt,
        };
        festivalLibraryThemes.set(saveThemeAs, {
          template,
          history: [{ ...template, createdAt: updatedAt }],
        });
      }
      festivalDraft.design = savedDesign;
      return json(response, 200, design());
    }
    Object.assign(campaign, input);
    if (festivalPage) Object.assign(festivalDraft.landing, festivalPage);
    return json(response, 200, campaign);
  }
  if (adminAccount && request.method === 'PATCH' && festivalPath?.[3] === 'relationships') {
    const activity =
      salesWizardDrafts.get(festivalPath[2]) ?? festivalMarketingDrafts.get(festivalPath[2]);
    if (activity) {
      if (!adminAccount.user.permissions.includes('settings.write')) return json(response, 403, {});
      const { expectedRevision, salesFestivalId, relatedFestivalId } = await body(request);
      if (expectedRevision !== activity.revision) return json(response, 409, {});
      if (activity.kind === 'MARKETING') activity.marketing.relatedFestivalId = relatedFestivalId;
      else activity.salesFestivalId = salesFestivalId;
      activity.revision += 1;
      return json(response, 200, activity);
    }
  }
  const festivalCommand = url.pathname.match(
    /^\/api\/v1\/campaigns\/([^/]+)\/(publication-gate|transitions)$/,
  );
  const festivalDocument = festivalCommand && festivalWizardDrafts.get(festivalCommand[1]);
  if (adminAccount && festivalDocument) {
    const { campaign, landing } = festivalDocument;
    const stockBlocked = (landing.filters.minimumQuantity ?? 1) > 2;
    const action = url.searchParams.get('action');
    if (festivalCommand[2] === 'publication-gate' && request.method === 'GET') {
      const fixtureBlockers = [];
      if (stockBlocked)
        fixtureBlockers.push({
          step: 'products',
          severity: 'BLOCKER',
          message: 'The collection has no sellable products.',
        });
      if (action === 'PUBLISH_NOW' && campaign.status !== 'ACTIVE')
        fixtureBlockers.push({
          step: 'basics',
          severity: 'BLOCKER',
          message: 'The campaign start time has not arrived.',
        });
      const warning = 'A linked activity has no remaining time within the festival window.';
      return json(response, 200, {
        revision: campaign.revision,
        ready: !fixtureBlockers.length,
        blockers: fixtureBlockers.map(({ message }) => message),
        warnings: [warning],
        festivalIssues: [
          ...fixtureBlockers,
          { step: 'marketing', severity: 'WARNING', message: warning },
        ],
      });
    }
    if (!adminAccount.user.permissions.includes('settings.write')) return json(response, 403, {});
    const input = await body(request);
    if (input.expectedRevision !== campaign.revision) return json(response, 409, {});
    if (stockBlocked) return json(response, 400, {});
    if (input.action === 'APPROVE' && campaign.status === 'DRAFT') campaign.status = 'APPROVED';
    else if (input.action === 'SCHEDULE' && campaign.status === 'APPROVED')
      campaign.status = 'SCHEDULED';
    else return json(response, 409, {});
    campaign.revision += 1;
    return json(response, 200, campaign);
  }
  if (adminAccount && url.pathname === `/api/v1/campaigns/${ADMIN_FESTIVAL_ID}/publication-gate`)
    return json(response, 200, {
      revision: 3,
      ready: true,
      blockers: [],
      warnings: [],
      festivalIssues: [],
    });
  const wizardDraft = salesWizardDrafts.get(wizardId);
  const wizardEndpoint = url.pathname.match(
    /^\/api\/v1\/(?:campaigns|promotions)\/([^/]+)\/(price-preview|product-preview|quota|quotas|sales-page|publication-gate|transitions)$/,
  );
  const wizardCampaign = wizardEndpoint && salesWizardDrafts.get(wizardEndpoint[1]);
  if (adminAccount && wizardCampaign) {
    const [, id, endpoint] = wizardEndpoint;
    if (endpoint === 'product-preview') {
      const slug = url.searchParams.get('slug');
      if (!salesWizardProducts.some((item) => item.slug === slug)) return json(response, 404, {});
      const { items } = wizardPricePreview(wizardCampaign, { productSlugs: [slug] });
      return json(response, 200, items[0]);
    }
    if (endpoint === 'publication-gate') {
      const blockers = salesWizardRules.has(id)
        ? []
        : ['Configure an explicit scope for the version 2 sales offer.'];
      return json(response, 200, {
        revision: wizardCampaign.revision,
        ready: blockers.length === 0,
        blockers,
        warnings: blockers.length
          ? []
          : [
              'Another sales offer overlaps this period and product scope. Checkout applies the eligible combination.',
            ],
      });
    }
    if (endpoint === 'sales-page' && request.method === 'GET') {
      return json(response, 200, {
        revision: wizardCampaign.revision,
        page: salesWizardPages.get(id) ?? null,
      });
    }
    if (endpoint === 'sales-page' || endpoint === 'transitions') {
      if (!adminAccount.user.permissions.includes('settings.write')) return json(response, 403, {});
      const input = await body(request);
      if (wizardCampaign.revision !== input.expectedRevision) return json(response, 409, {});
      wizardCampaign.revision++;
      if (endpoint === 'sales-page') {
        const page = input.page ? { ...input.page, banner: null } : null;
        salesWizardPages.set(id, page);
        return json(response, 200, { revision: wizardCampaign.revision, page });
      }
      if (!salesWizardRules.has(id)) return json(response, 400, {});
      wizardCampaign.status = input.action === 'SCHEDULE' ? 'SCHEDULED' : 'ACTIVE';
      wizardCampaign.history = [
        {
          version: wizardCampaign.revision,
          recordedAt: new Date().toISOString(),
          action: input.action,
          actorName: 'مدیر آزمایشی',
          snapshot: {},
          displayChanges: [
            {
              label: 'وضعیت',
              before: 'پیش‌نویس',
              after: wizardCampaign.status === 'ACTIVE' ? 'فعال' : 'زمان‌بندی‌شده',
            },
          ],
        },
      ];
      return json(response, 200, wizardCampaign);
    }
    if (endpoint === 'price-preview') {
      const input = await body(request);
      if (!Array.isArray(input.productSlugs)) return json(response, 400, {});
      return json(response, 200, wizardPricePreview(wizardCampaign, input));
    }
    if (endpoint === 'quota')
      return json(
        response,
        200,
        wizardQuota(id, url.searchParams.get('slug'), url.searchParams.get('variantId')),
      );
    if (!adminAccount.user.permissions.includes('settings.write')) return json(response, 403, {});
    const { items } = await body(request);
    return json(response, 200, {
      items: items.map((item) => {
        const quota = wizardQuota(id, item.slug, item.variantId);
        const updated = {
          ...quota,
          limit: item.limit,
          manualSold: item.manualSold,
          revision: quota.revision + 1,
          mode: item.variantId ? 'VARIANT' : 'SHARED',
        };
        salesWizardQuotas.set(`${id}/${item.slug}/${item.variantId ?? ''}`, updated);
        return updated;
      }),
    });
  }
  if (adminAccount && wizardDraft && url.pathname.startsWith('/api/v1/promotions/')) {
    if (request.method === 'GET')
      return json(response, 200, { rule: salesWizardRules.get(wizardId) ?? null });
    if (!adminAccount.user.permissions.includes('settings.write')) return json(response, 403, {});
    const input = await body(request);
    const rule = { ...input, expectedVersion: input.expectedVersion + 1 };
    salesWizardRules.set(wizardId, rule);
    return json(response, 200, { rule });
  }
  if (
    adminAccount &&
    (wizardDraft || (url.pathname === '/api/v1/campaigns' && request.method === 'POST'))
  ) {
    if (request.method === 'GET') {
      return json(response, 200, wizardDraft);
    }
    if (!adminAccount.user.permissions.includes('settings.write')) return json(response, 403, {});
    const { expectedRevision, festivalPage, ...input } = await body(request);
    if (input.kind === 'FESTIVAL' && !wizardDraft) {
      if (!festivalPage?.title || !festivalPage.story || festivalPage.slug !== input.slug)
        return json(response, 400, { message: 'Unexpected public festival identity.' });
      const campaign = {
        ...input,
        id: randomUUID(),
        archivedAt: null,
        status: 'DRAFT',
        ownerId: adminAccount.user.id,
        trackingId: input.slug,
        trackingLabel: input.slug,
        startsAt: '2026-12-15T09:30:00Z',
        endsAt: '2026-12-16T09:30:00Z',
        revision: 1,
        historyPage: 1,
        hasMoreHistory: false,
        history: [],
        plannedChannelCostToman: null,
        budget: {
          blockers: [],
          warnings: [],
          discountBudgetToman: 0,
          committedDiscountToman: 0,
          remainingDiscountToman: 0,
          usedOrders: 0,
          remainingUses: null,
        },
      };
      festivalWizardDrafts.set(campaign.id, {
        campaign,
        landing: {
          ...festivalPage,
          collectionMode: 'FILTERED',
          filters: { minimumQuantity: 1 },
          manualProductSlugs: [],
          placements: [],
          festivalMembership:
            input.activityVersion === 2
              ? {
                  mode: 'ALL',
                  stability: 'DYNAMIC',
                  includeSlugs: [],
                  excludeSlugs: [],
                  showOutOfStock: false,
                }
              : undefined,
        },
        design: null,
      });
      return json(response, 201, campaign);
    }
    if (input.kind === 'MARKETING' && !wizardDraft) {
      const item = { ...input, id: randomUUID(), status: 'DRAFT', revision: 1 };
      festivalMarketingDrafts.set(item.id, item);
      return json(response, 201, item);
    }
    if (
      !wizardDraft &&
      (input.activityVersion !== 2 || input.allProducts || input.salesScopeMode !== null)
    )
      return json(response, 400, { message: 'Unexpected sales draft scope.' });
    if (wizardDraft && expectedRevision !== wizardDraft.revision)
      return json(response, 409, { message: 'The campaign changed. Reload it before submitting.' });
    const id = wizardDraft?.id ?? randomUUID();
    const item = {
      kind: 'LEGACY',
      archivedAt: null,
      status: 'DRAFT',
      trackingId: input.slug,
      startsAt: '2026-12-15T09:30:00Z',
      endsAt: '2026-12-16T09:30:00Z',
      ownerId: adminAccount.user.id,
      mayDiscardDraft: true,
      historyPage: 1,
      hasMoreHistory: false,
      history: [],
      ...wizardDraft,
      ...input,
      id,
      revision: (wizardDraft?.revision ?? 0) + 1,
      budget: {
        blockers: [],
        warnings: [],
        discountBudgetToman: input.budgetToman,
        committedDiscountToman: 0,
      },
      salesDetails: {
        allProducts: input.allProducts,
        selectedProducts: input.productSlugs.length,
        selectedCategories: input.categorySlugs.length,
        quotaProducts: 0,
        discountBudgetToman: input.budgetToman,
      },
    };
    salesWizardDrafts.set(id, item);
    return json(response, wizardDraft ? 200 : 201, item);
  }

  if (adminAccount && url.pathname === '/api/v1/campaigns/selection-taxonomy') {
    return json(response, 200, {
      categories: [
        {
          id: 'wizard-rings',
          slug: 'wizard-rings',
          name: 'انگشتر',
          parentId: null,
          directProductCount: 72,
          subtreeProductCount: 72,
        },
      ],
      brands: [{ id: 'wizard-brand', slug: 'wizard-brand', name: 'برند آزمون' }],
    });
  }
  if (adminAccount && url.pathname === '/api/v1/campaigns/collection-options') {
    return json(response, 200, {
      items: [{ id: ADMIN_FESTIVAL_ID, slug: 'fixture-festival', name: 'مجموعهٔ نمونه' }],
      page: 1,
      hasMore: false,
    });
  }
  if (adminAccount && url.pathname === '/api/v1/campaigns/product-options') {
    if (request.method === 'POST') {
      const { selected } = await body(request);
      return json(response, 200, {
        items: salesWizardProducts.filter(({ slug }) => selected.includes(slug)),
        page: 1,
        hasMore: false,
      });
    }
    const members = url.searchParams.get('scope') === 'festival-members';
    const selected = url.searchParams.get('selected');
    const variantPage = Number(url.searchParams.get('variantPage') ?? 1);
    if (members && selected) {
      return json(response, 200, {
        items: salesWizardProducts.slice(0, 15).filter(({ slug }) => slug === selected),
        page: variantPage,
        hasMore: false,
      });
    }
    const page = Number(url.searchParams.get('page') ?? 1);
    const query = url.searchParams.get('q') ?? '';
    const stock = url.searchParams.get('stock');
    const matches = (members ? salesWizardProducts.slice(0, 15) : salesWizardProducts).filter(
      ({ name, availableQuantity }) =>
        name.includes(query) && (!stock || (stock === 'in-stock') === Boolean(availableQuantity)),
    );
    return json(response, 200, {
      items: matches.slice((page - 1) * 12, page * 12),
      page,
      hasMore: matches.length > page * 12,
    });
  }

  if (
    adminAccount &&
    request.method === 'POST' &&
    url.pathname === '/api/v1/growth-attribution/campaign-links'
  ) {
    const { destination, campaignId, campaign, source, medium, content } = await body(request);
    if (destination !== '/products' || !campaignId || !campaign || !source || !medium)
      return json(response, 400, { message: 'Unexpected link fixture.' });
    const link = new URL(destination, STOREFRONT_ORIGIN);
    link.search = new URLSearchParams({
      utm_source: source,
      utm_medium: medium,
      utm_campaign: campaign,
      utm_id: campaignId,
      ...(content ? { utm_content: content } : {}),
    });
    return json(response, 201, { url: link.href, campaignId, campaign });
  }

  if (
    adminAccount &&
    url.pathname === `/api/v1/campaigns/${ADMIN_OPERATIONS_FESTIVAL_ID}/public-page`
  ) {
    const initial = {
      slug: 'approved-spring',
      recurring: true,
      canRename: true,
      canApproveIndexing: true,
      indexApproved: false,
      prelaunchEnabled: false,
      updatedAt: CREATED_AT,
      seoTitle: null,
      seoDescription: null,
      shareImageId: null,
      shareImage: null,
      defaultTitle: 'جشنوارهٔ بهار',
      defaultDescription: 'معرفی جشنوارهٔ بهار گالری حمیدیان',
    };
    if (request.method === 'GET') return json(response, 200, initial);
    if (request.method === 'PUT') {
      if (!adminAccount.user.permissions.includes('cms.write')) return json(response, 403, {});
      const { slug, prelaunchEnabled, approveIndexing, seoTitle, seoDescription } =
        await body(request);
      return json(response, 200, {
        ...initial,
        slug,
        prelaunchEnabled,
        indexApproved: approveIndexing,
        seoTitle,
        seoDescription,
      });
    }
  }

  if (adminAccount && request.method === 'GET') {
    if (url.pathname === '/api/v1/auth/me') return json(response, 200, adminAccount.user);
    if (
      url.pathname === '/api/v1/operations/orders/completion' &&
      url.searchParams.get('q') === 'HS-HG033' &&
      adminAccount.user.permissions.includes('orders.read')
    ) {
      const orders = completionCardOrders(
        url.searchParams.get('view'),
        url.searchParams.get('state') === 'history',
      );
      return json(response, 200, {
        today: '2026-09-07',
        total: orders.length,
        page: 1,
        pageSize: 20,
        staff: [{ id: adminUser.id, label: 'کاربر آزمایشی' }],
        stats: { supplyToday: 0, late: 0, urgent: 1, ready: 0 },
        orders,
        history: [],
      });
    }
    const planningSearch = url.searchParams.get('q');
    if (
      planningSearch?.startsWith('HS-HG027') &&
      adminAccount.user.permissions.includes('orders.read')
    ) {
      const orders = planningCardOrders.filter(({ orderNumber }) =>
        orderNumber.includes(planningSearch),
      );
      if (url.pathname === '/api/v1/operations/orders/planning') {
        return json(response, 200, {
          orders,
          today: '2026-09-07',
          total: orders.length,
          page: 1,
          pageSize: 20,
          calendar: { workingDays: [], holidays: [], revision: 0 },
          staff: [],
          planHistory: [],
        });
      }
      if (url.pathname === '/api/v1/orders/overview') {
        return json(response, 200, {
          orders: orders.map(planningOrderOverview),
          stats: { total: orders.length, awaitingReview: 0, processing: orders.length, shipped: 0 },
          page: 1,
          limit: 20,
        });
      }
    }
    if (
      url.pathname === '/api/v1/orders/overview' &&
      adminAccount.user.permissions.includes('orders.read')
    ) {
      return json(response, 200, {
        orders: [],
        stats: { total: 0, awaitingReview: 0, processing: 0, shipped: 0 },
        page: 1,
        limit: 20,
      });
    }
    if (url.pathname === `/api/v1/campaigns/${ADMIN_OPERATIONS_FESTIVAL_ID}/analytics`) {
      if (!adminAccount.user.permissions.includes('finance.read')) return json(response, 403, {});
      const section = url.searchParams.get('section');
      const comparison = {
        id: ADMIN_FESTIVAL_ID,
        name: 'جشنوارهٔ بهار',
        activityType: 'FESTIVAL',
      };
      const day = {
        day: '2026-12-10',
        confirmedOrders: 1,
        collectedToman: 4600000,
        refundedToman: 0,
      };
      const variant = {
        key: 'report-variant',
        label: url.searchParams.get('product') === 'csv-formula' ? '=SUM(1,2)' : 'سایز آزمایشی',
        sku: 'REPORT-RING-52',
        slug: 'silver-ring',
        orders: 1,
        units: 2,
        amountToman: 3000000,
      };
      return json(response, 200, {
        campaignId: ADMIN_OPERATIONS_FESTIVAL_ID,
        name: 'جشنوارهٔ آزمایشی',
        defaultPeriodCapped: false,
        audience: { newCustomers: 1, returningCustomers: 0, cacToman: null, roas: null },
        comparisonOptions: [comparison],
        comparison:
          url.searchParams.get('compare') === comparison.id
            ? {
                ...comparison,
                period: { from: '2026-12-09', to: '2026-12-09', timezone: 'Asia/Tehran' },
                confirmedOrders: 1,
                collectedToman: 2500000,
                refundedToman: 0,
                discountToman: 200000,
                daily: [{ ...day, day: '2026-12-09', collectedToman: 2500000 }],
              }
            : null,
        checkedAt: '2026-12-19T13:00:00Z',
        period: { from: '2026-12-10', to: '2026-12-19', timezone: 'Asia/Tehran' },
        totals: {
          orders: 1,
          confirmedOrders: 1,
          units: 2,
          collectedToman: 4600000,
          discountToman: 300000,
          averageOrderToman: 4600000,
          orderConfirmationPercent: null,
        },
        breakdown: {
          membershipBasis: 'FIXED',
          memberOrders: 1,
          memberUnits: 2,
          memberMerchandiseToman: 3000000,
          offerOrders: 1,
          offerUnits: 2,
          offerMerchandiseToman: 3000000,
          attributedOrders: 0,
          attributedMerchandiseToman: 0,
          relatedMerchandiseToman: 3000000,
          wholeOrderMerchandiseToman: 5000000,
        },
        finance: {
          ordinaryDiscountToman: null,
          extraMerchandiseDiscountToman: 300000,
          shippingDiscountToman: 0,
          walletAppliedToman: 100000,
          referralDiscountToman: 0,
          purchaseRewardIssuedToman: 0,
          referralRewardIssuedToman: 0,
          refundedToman: 125000,
          netCollectedToman: 4475000,
          returnedUnits: 1,
          advertisingCostToman: 0,
          grossMarginBeforeServiceCostsToman: null,
        },
        daily: [
          day,
          {
            ...day,
            day: '2026-12-19',
            confirmedOrders: 0,
            collectedToman: 0,
            refundedToman: 125000,
          },
        ],
        topProducts: [],
        topCategories: [],
        topSources: [],
        funnel: null,
        states: [],
        groups: section === 'variants' ? [variant] : [],
        orders:
          section === 'orders'
            ? [
                {
                  id: ORDER_ID,
                  number: 'HS-T39-001',
                  state: 'CONFIRMED',
                  occurredAt: '2026-12-10T09:05:00Z',
                  collectedToman: 4600000,
                  relatedMerchandiseToman: 3000000,
                  wholeMerchandiseToman: 5000000,
                },
              ]
            : [],
        adjustments:
          section === 'adjustments'
            ? [
                {
                  id: ORDER_ID,
                  orderId: ORDER_ID,
                  number: 'HS-T39-001',
                  kind: 'REFUND',
                  occurredAt: '2026-12-12T10:00:00Z',
                  amountToman: 125000,
                  units: null,
                },
              ]
            : [],
        quota: { products: 0, limit: 0, siteSold: 0, reserved: 0, manualSold: 0, remaining: 0 },
        budget: { discountBudgetToman: 0, remainingDiscountToman: 0, committedDiscountToman: 0 },
        quotaItems: [],
        page: 1,
        hasMore: url.searchParams.get('product') === 'csv-too-many',
      });
    }
    if (url.pathname === '/api/v1/profile') {
      return json(response, 200, { firstName: 'مدیر', lastName: 'آزمایشی' });
    }
    if (url.pathname === '/api/v1/campaigns/overview') {
      const festival = {
        id: ADMIN_FESTIVAL_ID,
        name: 'جشنوارهٔ آزمایشی',
        kind: 'FESTIVAL',
        managementPurpose: null,
      };
      const sale = {
        id: ADMIN_ENDED_ID,
        name: 'پیشنهاد پایان‌یافته',
        kind: 'LEGACY',
        managementPurpose: 'SALES',
      };
      const view = url.searchParams.get('view');
      const status = url.searchParams.get('status');
      const startsTehran = '1405/09/24 13:00';
      const endsTehran = '1405/09/25 13:00';
      return json(response, 200, {
        activities:
          (!view || view === 'festivals') &&
          (!status || status === 'PAUSED') &&
          url.searchParams.get('fromTehran') < endsTehran &&
          url.searchParams.get('toTehran') > startsTehran
            ? [{ ...festival, startsTehran, endsTehran, status: 'PAUSED', related: [sale] }]
            : [],
        hasMore: false,
        alerts: [{ kind: 'PUBLICATION_BLOCKED', activity: festival }],
        recentlyEnded: [{ activity: sale, endedAt: '2026-12-15T10:00:00Z' }],
      });
    }
    if (
      url.pathname === '/api/v1/growth-attribution/dashboard' &&
      url.searchParams.get('limit') === '1'
    ) {
      if (!adminAccount.user.permissions.includes('finance.read')) return json(response, 403, {});
      const from = url.searchParams.get('from');
      const to = url.searchParams.get('to');
      if (from === '2026-10-01') return json(response, 503, {});
      const cost = from === '2026-10-02' ? null : 0;
      return json(response, 200, {
        period: { from, to, timezone: 'Asia/Tehran' },
        totals: {
          confirmedOrders: 2,
          campaignAttributedOrders: 1,
          netCollectedToman: 200000,
          orderDiscountToman: 12000,
          recordedSpendToman: cost,
        },
        daily: [
          {
            day: to,
            netCollectedToman: 200000,
            orderDiscountToman: 12000,
            recordedSpendToman: cost,
          },
        ],
      });
    }
    if (url.pathname === '/api/v1/campaigns') {
      const view = url.searchParams.get('view');
      const rows = [
        ['festivals', ADMIN_FESTIVAL_ID, 'جشنوارهٔ آزمایشی', 'FESTIVAL', 'PAUSED'],
        ['sales', '70000000-0000-4000-8000-000000000019', 'پیشنهاد نقره', 'LEGACY', 'ACTIVE'],
        ['sales', ADMIN_DRAFT_ID, 'پیش‌نویس بدون وابستگی', 'LEGACY', 'DRAFT'],
        ['sales', ADMIN_ENDED_ID, 'پیشنهاد پایان‌یافته', 'LEGACY', 'ENDED'],
        ['marketing', ADMIN_LIVE_ID, 'بازاریابی آزمایشی', 'MARKETING', 'ACTIVE'],
      ];
      const q = url.searchParams.get('q') ?? '';
      const state = url.searchParams.get('status');
      const from = url.searchParams.get('fromTehran');
      const to = url.searchParams.get('toTehran');
      if (q === 'خطای آزمایشی') return json(response, 503, { message: 'Fixture unavailable.' });
      if (from && to && from >= to)
        return json(response, 400, { message: 'Invalid fixture dates.' });
      const startsTehran = '1405/09/24 13:00';
      const endsTehran = '1405/09/25 13:00';
      const items = rows
        .filter(
          ([section, , name, , status]) =>
            (!view || view === section) &&
            name.includes(q) &&
            (!state || state === status) &&
            (!from || endsTehran > from) &&
            (!to || startsTehran < to),
        )
        .map(([section, id, name, kind, status]) => ({
          id,
          name,
          kind,
          status,
          revision: 3,
          archivedAt: null,
          startsTehran,
          endsTehran,
          mayDiscardDraft: id === ADMIN_DRAFT_ID,
          ...(section === 'marketing' ? { activityRole: 'MARKETING' } : {}),
          ...(section === 'sales' ? { managementPurpose: 'SALES' } : {}),
        }));
      if (!view || view === 'sales') {
        items.push(
          ...[...salesWizardDrafts.values()].filter(
            (item) =>
              item.name.includes(q) &&
              (!state || item.status === state) &&
              (!from || item.endsTehran > from) &&
              (!to || item.startsTehran < to),
          ),
        );
      }
      if (!view || view === 'festivals') {
        items.push(
          ...[...festivalWizardDrafts.values()]
            .map(({ campaign }) => campaign)
            .filter(
              (item) =>
                item.name.includes(q) &&
                (!state || item.status === state) &&
                (!from || item.endsTehran > from) &&
                (!to || item.startsTehran < to),
            ),
        );
      }
      return json(response, 200, {
        items,
        page: Number(url.searchParams.get('page') ?? 1),
        hasMore: false,
        counts: {
          total: items.length,
          active: items.filter(({ status }) => status === 'ACTIVE').length,
          drafts: items.filter(({ status }) => status === 'DRAFT').length,
        },
      });
    }
    if (url.pathname === '/api/v1/cart-recovery/admin/report') {
      return json(response, 200, {
        saved: 0,
        abandoned: 0,
        restored: 0,
        ordered: 0,
        paid: 0,
        policy: { remindersEnabled: false, idleHours: 24, retentionDays: 30 },
      });
    }
    if (
      [ADMIN_FESTIVAL_ID, ADMIN_OPERATIONS_FESTIVAL_ID].some(
        (id) => url.pathname === `/api/v1/campaigns/${id}/landing`,
      )
    ) {
      return json(response, 200, {
        revision: 3,
        landing: {
          slug: 'fixture-festival',
          title: 'جشنوارهٔ آزمایشی',
          story: 'معرفی جشنواره',
          seoMode: 'RECURRING',
          collectionMode: 'FILTERED',
          filters: { minimumQuantity: 1 },
          manualProductSlugs: [],
          placements: [],
        },
      });
    }
    if (
      [ADMIN_FESTIVAL_ID, ADMIN_OPERATIONS_FESTIVAL_ID].some(
        (id) => url.pathname === `/api/v1/campaigns/${id}/design`,
      )
    ) {
      return json(response, 200, {
        revision: 3,
        design: null,
        media: [],
        history: [],
        presets: [festivalPreset],
      });
    }
    if (url.pathname === `/api/v1/campaigns/${ADMIN_FESTIVAL_ID}/relationships`) {
      return json(response, 200, { items: [], page: 1, hasMore: false });
    }
    if (url.pathname === `/api/v1/campaigns/${ADMIN_OPERATIONS_FESTIVAL_ID}/relationships`) {
      return json(response, 200, {
        items:
          url.searchParams.get('role') === 'SALES'
            ? [
                {
                  id: ADMIN_OPERATIONS_OFFER_ID,
                  name: 'پیشنهاد متصل آزمایشی',
                  status: 'ACTIVE',
                  revision: 3,
                  relationships: ['SALES_OFFER'],
                },
              ]
            : [],
        page: 1,
        hasMore: false,
      });
    }
    if (url.pathname === `/api/v1/campaigns/${ADMIN_OPERATIONS_FESTIVAL_ID}/operations/health`) {
      if (!adminAccount.user.permissions.includes('orders.read')) return json(response, 403, {});
      return json(response, 200, {
        checkedAt: new Date().toISOString(),
        canReadBudget: adminAccount.user.permissions.includes('finance.read'),
        alerts: [
          { code: 'RECONCILIATION', severity: 'CRITICAL', count: 1 },
          { code: 'QUOTA_LOW', severity: 'BUSINESS', count: 2, offerId: ADMIN_OPERATIONS_OFFER_ID },
        ],
      });
    }
    if (url.pathname === `/api/v1/campaigns/${ADMIN_OPERATIONS_FESTIVAL_ID}/operations`) {
      if (!adminAccount.user.permissions.includes('orders.read')) return json(response, 403, {});
      return json(response, 200, {
        checkedAt: '2026-12-15T09:30:00Z',
        publication: 'LIVE',
        landingSlug: 'fixture-festival',
        salesRuleConfigured: false,
        festival: {
          version: 3,
          navigation: true,
          announcement: false,
          publicationError: null,
          stockShortfallProducts: 0,
          missingDefaultPriceProducts: 0,
        },
        orders: {
          registered: 1,
          confirmed: 1,
          pending: 0,
          awaitingReceipt: 0,
          rejectedReceipt: 0,
          cancelled: 0,
          reconciliation: 0,
          paymentFailed: 0,
          overdueReservations: 0,
          expired: 0,
        },
        orderItems: [
          {
            id: ORDER_ID,
            number: 'HS-T37-001',
            createdAt: '2026-12-15T09:25:00Z',
            state: 'CONFIRMED',
            discountApplied: true,
          },
        ],
        orderPage: 1,
        hasMoreOrders: false,
        quota: { products: 0, limit: 0, siteSold: 0, manualSold: 0, reserved: 0, remaining: 0 },
        quotaItems: [],
        quotaPage: 1,
        hasMoreQuotas: false,
        finance: null,
      });
    }
    if (
      [ADMIN_FESTIVAL_ID, ADMIN_OPERATIONS_OFFER_ID].some(
        (id) => url.pathname === `/api/v1/promotions/${id}`,
      )
    ) {
      return json(response, 200, { rule: null });
    }
    if (
      [
        ADMIN_MARKETING_ID,
        ADMIN_FESTIVAL_ID,
        ADMIN_LIVE_ID,
        ADMIN_OPERATIONS_FESTIVAL_ID,
        ADMIN_OPERATIONS_OFFER_ID,
      ].some((id) => url.pathname === `/api/v1/campaigns/${id}`)
    ) {
      const operationsFestival = url.pathname.endsWith(ADMIN_OPERATIONS_FESTIVAL_ID);
      const operationsOffer = url.pathname.endsWith(ADMIN_OPERATIONS_OFFER_ID);
      const festival = operationsFestival || url.pathname.endsWith(ADMIN_FESTIVAL_ID);
      const live = url.pathname.endsWith(ADMIN_LIVE_ID);
      return json(response, 200, {
        id: url.pathname.split('/').at(-1),
        kind: festival ? 'FESTIVAL' : operationsOffer ? 'LEGACY' : 'MARKETING',
        status: festival ? 'PAUSED' : live || operationsOffer ? 'ACTIVE' : 'APPROVED',
        slug: festival ? 'fixture-festival' : 'fixture-marketing',
        name: festival
          ? 'جشنوارهٔ آزمایشی'
          : operationsOffer
            ? 'پیشنهاد متصل آزمایشی'
            : 'بازاریابی آزمایشی',
        ...(operationsFestival ? { activityVersion: 2 } : {}),
        ...(operationsOffer
          ? {
              activityVersion: 2,
              managementPurpose: 'SALES',
              salesFestivalId: ADMIN_OPERATIONS_FESTIVAL_ID,
            }
          : {}),
        revision: 3,
        startsAt: '2026-12-15T09:30:00Z',
        endsAt: operationsOffer
          ? new Date(Date.now() + 86400000).toISOString()
          : '2026-12-16T09:30:00Z',
        startsTehran: '1405/09/24 13:00',
        endsTehran: '1405/09/25 13:00',
        ownerId: adminUser.id,
        goal: '',
        message: 'پیام نمونه',
        allProducts: true,
        productSlugs: [],
        categorySlugs: [],
        budgetToman: 0,
        budget: { blockers: [], warnings: [], discountBudgetToman: 0, committedDiscountToman: 0 },
        channel: 'email',
        trackingId: 'fixture-marketing',
        historyPage: 1,
        hasMoreHistory: false,
        ...(festival
          ? {
              history: [
                {
                  version: 3,
                  action: 'PUBLICATION_BLOCKED',
                  actorUserId: adminUser.id,
                  actorName: 'مدیر آزمایشی',
                  recordedAt: '2026-12-15T09:30:00Z',
                  displayChanges: [{ label: 'وضعیت', before: 'زمان‌بندی‌شده', after: 'متوقف' }],
                  snapshot: {
                    technicalOnly: 'شناسه فنی آزمایشی',
                    publicationError:
                      'Another festival uses the same period. Choose a different time window.',
                  },
                },
              ],
            }
          : operationsOffer
            ? { history: [] }
            : { marketing: { destinationPath: '/products' }, history: [] }),
      });
    }
    if (url.pathname === '/api/v1/inventory/warehouses') {
      return json(response, 200, [smokeWarehouse]);
    }
    if (url.pathname === '/api/v1/inventory/stock/catalog') {
      const items = url.searchParams.get('warehouseId') === smokeWarehouse.id ? smokeStock : [];
      return json(response, 200, items);
    }
  }

  if (request.method === 'GET' && url.pathname === '/health') {
    return json(response, 200, { status: 'ok' });
  }

  if (request.method === 'POST' && url.pathname === '/__e2e/reset') {
    paymentConfirmed = false;
    walletPayment = null;
    orderCreatedAt = CREATED_AT;
    paymentConfirmedAt = PAID_AT;
    orderCreated = false;
    receiptSubmitted = false;
    apiUnavailable = false;
    catalogInteractionFixture = false;
    campaignPlacements = false;
    cartCampaignEnabled = false;
    campaignPlacementEndsAt = null;
    homepageGift = {};
    festivalHeader = null;
    measuredStages.clear();
    return json(response, 200, { reset: true });
  }

  if (request.method === 'POST' && url.pathname === '/__e2e/wallet-payment') {
    const { state } = await body(request);
    if (!['pending', 'expired', 'reconciliation'].includes(state))
      return json(response, 400, { message: 'Unknown wallet payment state.' });
    walletPayment = state;
    orderCreated = true;
    return json(response, 200, { state });
  }

  if (request.method === 'POST' && url.pathname === '/__e2e/campaign-placements') {
    campaignPlacements = Boolean((await body(request)).enabled);
    campaignPlacementEndsAt = campaignPlacements
      ? new Date(Date.now() + 90_000).toISOString()
      : null;
    return json(response, 200, { campaignPlacements });
  }

  if (request.method === 'POST' && url.pathname === '/__e2e/cart-campaign') {
    cartCampaignEnabled = Boolean((await body(request)).enabled);
    return json(response, 200, { enabled: cartCampaignEnabled });
  }

  if (request.method === 'GET' && url.pathname === '/api/v1/promotions/public') {
    return json(response, 200, { available: cartCampaignEnabled, items: [] });
  }

  if (url.pathname === '/__e2e/homepage-gift') {
    if (request.method === 'POST') homepageGift = await body(request);
    return json(response, 200, {});
  }

  if (request.method === 'POST' && url.pathname === '/__e2e/festival-header') {
    const { state, showCountdown, sameFestival, endsAt } = await body(request);
    festivalHeader = state
      ? {
          state,
          showCountdown: showCountdown !== false,
          sameFestival: sameFestival === true,
          endsAt:
            endsAt ?? festivalHeader?.endsAt ?? new Date(Date.now() + 5 * 60_000).toISOString(),
          countdownEndsAt:
            festivalHeader?.countdownEndsAt ?? new Date(Date.now() + 130 * 60_000).toISOString(),
        }
      : null;
    return json(response, 200, { festivalHeader });
  }

  if (request.method === 'GET' && url.pathname === '/api/v1/campaigns/public/sitemap') {
    return json(response, 200, {
      entries: [
        { slug: 'approved-spring', updatedAt: CREATED_AT },
        ...(campaignPlacements ? [{ slug: 'nowruz', updatedAt: CREATED_AT }] : []),
      ],
    });
  }

  if (request.method === 'GET' && url.pathname === '/api/v1/campaigns/public/header') {
    return json(response, 200, {
      navigation: mockFestivalHeaderPlacement('NAVIGATION'),
      countdown: mockFestivalHeaderPlacement('COUNTDOWN'),
    });
  }

  if (request.method === 'GET' && url.pathname === '/api/v1/campaigns/public/activity') {
    return json(response, 200, {
      activeIds: [
        ...(festivalHeader?.sameFestival && festivalHeader.state !== 'active'
          ? []
          : ['festival-nowruz']),
        ...(festivalHeader?.state === 'active' ? ['festival-header'] : []),
      ],
    });
  }

  if (
    request.method === 'GET' &&
    ['/api/v1/campaigns/public/banner', '/api/v1/campaigns/public/placement'].includes(url.pathname)
  ) {
    const slug = url.searchParams.get('slug');
    const slot = url.searchParams.get('slot');
    if (slot === 'HOME_HERO' || slot === 'CATALOG') {
      return json(response, 200, {
        banner: campaignPlacements
          ? {
              campaignId: 'festival-nowruz',
              name: 'جشنوارهٔ نوروز',
              message: 'پیشنهاد ویژهٔ نوروز',
              endsAt: campaignPlacementEndsAt,
              ctaPath: '/campaigns/festival-nowruz',
              ctaLabel: 'دیدن جشنوارهٔ نوروز',
              media: { ...media, url: `${MOCK_API_ORIGIN}/media/gift-intro-desktop.png` },
              mobileMedia: { ...media, url: `${MOCK_API_ORIGIN}/media/gift-intro-mobile.png` },
              textColor: '#ffffff',
              display: {
                title: slot === 'HOME_HERO' ? 'اسلاید اختصاصی نوروز' : 'پیشنهاد کاتالوگ نوروز',
                homePosition: 2,
                backgroundColor: '#20162e',
                textBackgroundColor: '#002244',
                textBackgroundOpacity: 50,
              },
            }
          : null,
      });
    }
    if (slot === 'NAVIGATION' || slot === 'COUNTDOWN') {
      return json(response, 200, { banner: mockFestivalHeaderPlacement(slot) });
    }
    const matches =
      url.pathname.endsWith('/banner') ||
      (slot === 'CATEGORY' && slug === 'rings') ||
      (slot === 'PRODUCT' && slug === 'silver-ring');
    return json(response, 200, {
      banner:
        campaignPlacements && matches
          ? {
              name: 'کمپین نوروز',
              message: 'مجموعهٔ نوروزی',
              ctaPath: '/campaigns/nowruz',
              ctaLabel: 'دیدن مجموعه',
              endsAt: '2099-03-22T12:00:00.000Z',
              media: { ...media, id: PRODUCT_ID },
            }
          : null,
    });
  }

  if (
    request.method === 'GET' &&
    url.pathname.startsWith('/api/v1/campaigns/public/landing-redirect/')
  ) {
    if (['spring-2025', 'spring-old'].includes(url.pathname.split('/').at(-1)))
      return json(response, 200, {
        destinationPath: '/campaigns/approved-spring',
        permanent: true,
      });
    return json(response, 404, {});
  }

  if (request.method === 'GET' && url.pathname.startsWith('/api/v1/campaigns/public/landing/')) {
    const slug = url.pathname.split('/').at(-1);
    const page = Number(url.searchParams.get('page') ?? '1');
    if (['festival-history', 'festival-history-paused'].includes(slug)) {
      if (page > 2 || url.searchParams.has('productsOnly')) return json(response, 404, {});
      const items =
        page === 1
          ? [
              { ...product, salePriceToman: 925_000, compareAtPriceToman: null },
              {
                ...product,
                id: 'history-sold-out',
                slug: 'history-sold-out',
                name: 'نقرهٔ ناموجود',
                availableQuantity: 0,
                isAvailable: false,
              },
            ]
          : [{ ...product, id: 'history-chain', slug: 'history-chain', name: 'زنجیر دورهٔ پیشین' }];
      return json(response, 200, {
        slug,
        title: 'جشنوارهٔ بهار پیشین',
        story: 'معرفی دورهٔ پیشین',
        isFestival: true,
        active: false,
        historicalStatus: slug.endsWith('-paused') ? 'PAUSED' : 'ENDED',
        seoMode: 'RECURRING',
        media: null,
        ctaPath: '/products',
        ctaLabel: 'مشاهدهٔ محصولات فروشگاه',
        products: { items, total: 25, totalPages: 2, page, pageSize: 24 },
      });
    }
    if (['approved-spring', 'spring-upcoming'].includes(slug)) {
      const active = slug === 'approved-spring';
      if (page > 1 || (!active && url.searchParams.has('productsOnly')))
        return json(response, 404, {});
      return json(response, 200, {
        slug,
        title: 'جشنوارهٔ بهار',
        story: 'معرفی مجموعهٔ بهاری گالری حمیدیان',
        seoMode: 'RECURRING',
        isFestival: true,
        active,
        media: null,
        ...(!active ? { upcomingStartsAt: '2027-03-20T08:30:00Z' } : {}),
        seo: {
          title: 'مجموعهٔ بهار نقره',
          description: 'معرفی مجموعهٔ اختصاصی بهار',
          indexable: active,
          shareImage: { ...media, url: `${MOCK_API_ORIGIN}/media/gift-intro-desktop.png` },
        },
        ctaPath: '/products',
        ctaLabel: 'مشاهدهٔ محصولات فروشگاه',
        products: {
          items: active ? [product] : [],
          total: active ? 1 : 0,
          totalPages: active ? 1 : 0,
          page: 1,
          pageSize: 24,
        },
      });
    }
    const sales = [...salesWizardPages.entries()].find(([, landing]) => landing?.slug === slug);
    if (sales) {
      const [id, landing] = sales;
      const campaign = salesWizardDrafts.get(id);
      const rule = salesWizardRules.get(id);
      if (campaign?.status !== 'ACTIVE' || page !== 1) return json(response, 404, {});
      return json(response, 200, {
        slug,
        title: landing.title,
        story: landing.story,
        salesOffer: {
          showCountdown: landing.showCountdown,
          conditions: rule?.couponCode ? ['COUPON', 'MINIMUM'] : [],
          minimumToman: rule?.minSubtotalToman || null,
        },
        seoMode: 'TEMPORARY',
        campaignId: id,
        active: true,
        endsAt: new Date(Date.now() + 3600000).toISOString(),
        media: null,
        ctaPath: '/products',
        ctaLabel: 'مشاهدهٔ محصولات فروشگاه',
        products: {
          items: [{ ...product, campaignOffer: null }],
          total: 1,
          totalPages: 1,
          page: 1,
          pageSize: 24,
        },
      });
    }
    const sameFestival = slug === 'festival-nowruz' && festivalHeader?.sameFestival;
    const liveFestival =
      slug === 'festival-nowruz' && (!sameFestival || festivalHeader.state === 'active');
    const endedFestival =
      slug === 'festival-ended' || (sameFestival && festivalHeader.state === 'ended');
    const festival = liveFestival || endedFestival;
    if (
      ![
        'nowruz',
        'festival-nowruz',
        'festival-ended',
        'weekend',
        'archived-nowruz',
        'empty-collection',
      ].includes(slug) ||
      page > (slug === 'nowruz' || liveFestival ? 2 : 1) ||
      (endedFestival && url.searchParams.has('productsOnly'))
    ) {
      return json(response, 404, { message: 'Campaign landing not found.' });
    }
    const hasProducts = !endedFestival && slug !== 'archived-nowruz' && slug !== 'empty-collection';
    const count = hasProducts ? (slug === 'nowruz' || festival ? 2 : 1) : 0;
    const artwork = {
      media: { ...media, id: PRODUCT_ID, altText: 'تصویر مزایای جشنواره' },
      mobileMedia: null,
      stillMedia: null,
    };
    const endsAt =
      sameFestival && liveFestival
        ? festivalHeader.endsAt
        : new Date(Date.now() + 3 * 86_400_000 + 720_000).toISOString();
    const festivalHero = {
      media: {
        ...media,
        altText: 'تصویر دسکتاپ جشنواره',
        url: `${MOCK_API_ORIGIN}/media/gift-intro-desktop.png`,
      },
      mobileMedia: {
        ...media,
        altText: 'تصویر موبایل جشنواره',
        url: `${MOCK_API_ORIGIN}/media/gift-intro-mobile.png`,
      },
      stillMedia: null,
    };
    const festivalRing = {
      ...product,
      secondaryMedia: festivalHero.mobileMedia,
      campaignOffer: {
        campaignId: slug,
        name: 'جشنوارهٔ نوروز',
        endsAt,
        conditions: [],
        minimumToman: null,
        price: {
          regularToman: 800_000,
          discountToman: 80_000,
          finalToman: 720_000,
          discountPercent: 10,
        },
      },
      campaignQuota: {
        campaignId: slug,
        name: 'جشنوارهٔ نوروز',
        endsAt,
        limit: 5,
        sold: 2,
        remaining: 3,
      },
    };
    return json(response, 200, {
      slug,
      title: slug === 'nowruz' ? 'مجموعهٔ نوروز' : 'مجموعهٔ آزمایشی',
      story: 'انتخاب‌هایی برای هدیه دادن.',
      seoMode: slug === 'weekend' ? 'TEMPORARY' : 'RECURRING',
      isFestival: festival,
      ...(liveFestival && !url.searchParams.has('productsOnly')
        ? {
            campaignId: slug,
            endsAt,
            design: {
              theme: {
                background: '#16131b',
                surface: '#2c2434',
                foreground: '#ffffff',
                accent: '#f0acd6',
                decoration: 'NONE',
                motion: 'SOFT',
                card: {
                  surface: '#21162d',
                  border: '#f0acd6',
                  discount: '#ffc8ea',
                  tag: '#ffd49a',
                  price: '#ffdda8',
                  quota: '#9ed0c0',
                  action: '#d0b9ff',
                  density: 'COMPACT',
                  shadow: 'SOFT',
                  showDescription: false,
                  hoverEmphasis: false,
                },
              },
              filterCategories: [{ label: 'انگشتر', value: 'rings', count: 2 }],
              filterBrands: [],
              sections: [
                {
                  kind: 'HERO',
                  title: 'اسلایدهای جشنواره',
                  layout: 'GRID',
                  slides: [
                    {
                      ...festivalHero,
                      title: 'جشنوارهٔ فروش نقره',
                      subtitle: 'زیورآلات نقره با پیشنهادهای جشنواره',
                      overlay: 'STRONG',
                      actionLabel: 'دیدن همهٔ محصولات',
                      actionPath: '#campaign-products',
                    },
                    {
                      ...festivalHero,
                      title: 'تصویر دارای متن',
                      subtitle: 'متن تکرارشونده',
                      overlay: 'NONE',
                      showText: false,
                      showAction: false,
                    },
                  ],
                },
                { kind: 'COUNTDOWN', title: 'زمان باقی‌مانده تا پایان جشنواره', layout: 'GRID' },
                {
                  kind: 'CATEGORIES',
                  title: 'دسته‌های جشنواره',
                  layout: 'GRID',
                  categories: [{ name: 'انگشتر', slug: 'rings', media }],
                },
                {
                  kind: 'BUDGET',
                  title: 'خرید بر اساس بودجه',
                  layout: 'GRID',
                  entries: [{ title: 'هدیهٔ اقتصادی', maxPriceToman: 900000 }],
                },
                {
                  kind: 'DISCOUNTS',
                  title: 'تخفیف‌های بزرگ جشنواره',
                  description: 'پیشنهادهای ویژهٔ محصولات منتخب',
                  layout: 'GRID',
                  highlighted: true,
                },

                {
                  kind: 'HIGHLIGHTS',
                  title: 'مزایای جشنواره',
                  description: 'راهنمای خرید در جشنواره',
                  highlighted: true,
                  artwork,
                  layout: 'GRID',
                },
                { kind: 'PICKS', title: 'منتخب جشنواره', layout: 'GRID', products: [festivalRing] },
                { kind: 'PRODUCTS', title: 'همهٔ محصولات جشنواره', layout: 'GRID' },
              ],
            },
          }
        : {}),
      active: !endedFestival && slug !== 'archived-nowruz',
      media: { ...media, id: PRODUCT_ID },
      ctaPath: '/products',
      ctaLabel: 'دیدن همهٔ محصولات',
      products: {
        total: count,
        page,
        pageSize: 1,
        totalPages: count,
        items: hasProducts ? [page === 1 ? (festival ? festivalRing : product) : seoProduct] : [],
      },
    });
  }

  if (request.method === 'GET' && url.pathname === '/__e2e/measurement-stages') {
    return json(response, 200, [...measuredStages]);
  }
  if (url.pathname === '/__e2e/measurements') {
    if (request.method === 'POST') measurements.length = 0;
    return json(response, 200, measurements);
  }

  if (request.method === 'POST' && url.pathname === '/__e2e/approve-receipt') {
    if (!receiptSubmitted) return json(response, 409, { message: 'No receipt to approve.' });
    if (!paymentConfirmed) paymentConfirmedAt = new Date().toISOString();
    paymentConfirmed = true;
    return json(response, 200, { paymentConfirmed });
  }

  if (request.method === 'POST' && url.pathname === '/__e2e/api-unavailable') {
    apiUnavailable = Boolean((await body(request)).enabled);
    return json(response, 200, { apiUnavailable });
  }

  if (request.method === 'POST' && url.pathname === '/__e2e/catalog-interaction') {
    catalogInteractionFixture = Boolean((await body(request)).enabled);
    return json(response, 200, { enabled: catalogInteractionFixture });
  }

  if (request.method === 'GET' && url.pathname.startsWith('/media/gallery-')) {
    const image = galleryImages.find(({ name }) => url.pathname === `/media/gallery-${name}.png`);
    if (image) {
      response.writeHead(200, { 'Content-Type': 'image/png' });
      return response.end(Buffer.from(image.base64, 'base64'));
    }
  }

  if (apiUnavailable && url.pathname.startsWith('/api/v1/')) {
    return json(response, 503, { message: 'Mock API is unavailable.' });
  }

  if (
    request.method === 'GET' &&
    [
      '/media/silver-ring.png',
      '/media/gift-intro-desktop.png',
      '/media/gift-intro-mobile.png',
    ].includes(url.pathname)
  ) {
    const pixel = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAEAAAABAAQMAAACQp+OdAAAAIGNIUk0AAHomAACAhAAA+gAAAIDoAAB1MAAA6mAAADqYAAAXcJy6UTwAAAAGUExURejl4f///9E5aMAAAAABYktHRAH/Ai3eAAAAB3RJTUUH6gkLFAI3ML67FQAAAA9JREFUKM9jYBgFo4B8AAACQAABjMWrdwAAAABJRU5ErkJggg==',
      'base64',
    );
    response.writeHead(200, {
      'Content-Type': 'image/png',
      'Cache-Control': 'public, max-age=3600',
    });
    return response.end(pixel);
  }

  if (request.method === 'GET' && url.pathname === '/api/v1/site-settings/public/gift-finder') {
    return json(response, 200, {
      enabled: !homepageGift.disabled,
      options: {
        recipient: [
          { value: 'recipient:mother', label: 'مادر' },
          { value: 'recipient:father', label: 'پدر' },
          { value: 'recipient:partner', label: 'همسر / پارتنر' },
          { value: 'recipient:friend', label: 'دوست' },
          { value: 'recipient:sister', label: 'خواهر' },
          { value: 'recipient:brother', label: 'برادر' },
          { value: 'recipient:child', label: 'فرزند' },
          { value: 'recipient:colleague', label: 'همکار' },
          { value: 'recipient:self', label: 'برای خودم' },
          { value: 'recipient:other', label: 'سایر افراد' },
          { value: 'women', label: 'بانوان' },
        ],
        occasion: [
          ...giftAttributeFixtures[0].values,
          { value: 'graduation', label: 'فارغ‌التحصیلی' },
          { value: 'mothers-day', label: 'روز مادر' },
          { value: 'fathers-day', label: 'روز پدر' },
          { value: 'valentine', label: 'ولنتاین' },
          { value: 'wedding', label: 'ازدواج' },
          { value: 'engagement', label: 'نامزدی' },
          { value: 'surprise', label: 'سورپرایز' },
          { value: 'appreciation', label: 'قدردانی' },
          { value: 'promotion', label: 'ارتقا' },
          { value: 'yalda', label: 'یلدا' },
          { value: 'no-occasion', label: 'بدون مناسبت' },
          { value: 'other', label: 'سایر مناسبت‌ها' },
        ],
        style: [
          ...giftAttributeFixtures[1].values.map((style) => ({
            ...style,
            categoryIds: [catalogCategory.id],
            ...(style.value === 'minimal'
              ? { mediaUrl: media.url, mediaMimeType: media.mimeType }
              : {}),
          })),
          { value: 'sport-watch', label: 'ساعت اسپرت', categoryIds: ['watch-fixture'] },
        ],
        category: [
          {
            value: 'rings',
            label: 'انگشتر',
            categoryId: catalogCategory.id,
            mediaUrl: media.url,
            mediaMimeType: media.mimeType,
          },
          { value: 'watches', label: 'ساعت', categoryId: 'watch-fixture' },
        ],
      },
      budgetBands: [
        { label: 'تا یک میلیون تومان', minToman: 1, maxToman: 1000000, enabled: true },
        { label: '۶۰۰ تا ۷۰۰ هزار تومان', minToman: 600_000, maxToman: 700_000, enabled: true },
      ],
      priorities: [{ recipient: 'recipient:mother', occasion: 'yalda', priority: 10 }],
      presets: activeGiftFixtures(),
    });
  }

  if (request.method === 'GET' && url.pathname === '/api/v1/site-settings/public') {
    return json(response, 200, {
      giftFinderEnabled: !homepageGift.disabled,
      headerCategories: [],
      announcement: {
        enabled: false,
        message: null,
        countdownMode: 'NONE',
        durationSeconds: null,
        endsAt: null,
        ctaLabel: null,
        ctaHref: null,
      },
      catalogHeroEnabled: false,
      catalogHeroTitle: null,
      catalogHeroSubtitle: null,
      catalogHeroMedia: null,
      catalogHeroMobileMedia: null,
      galleryName: 'نقره حمیدیان',
      footerAbout: null,
      contactAddress: null,
      contactPhoneNumbers: [],
      contactEmail: null,
      instagramUrl: null,
      telegramUrl: null,
      baleUrl: null,
    });
  }

  if (request.method === 'GET' && url.pathname === '/api/v1/site-settings/public/pages/PRIVACY') {
    return json(response, 200, {
      key: 'PRIVACY',
      title: 'حریم خصوصی',
      eyebrow: null,
      subtitle: null,
      body: null,
      sections: [],
    });
  }

  if (request.method === 'GET' && url.pathname === '/api/v1/site-settings/public/homepage') {
    const showGiftFinderIntro = homepageGift.enabled && !homepageGift.disabled;
    return json(response, 200, {
      ...(homepageGift.withGuide
        ? {
            guideArticles: [
              {
                ...guideSummary,
                cardMedia: { ...media, altText: 'تصویر مقالهٔ آزمایشی' },
              },
            ],
          }
        : {}),
      giftFinderIntro: showGiftFinderIntro
        ? {
            enabled: true,
            eyebrow: 'راهنمای انتخاب هدیه',
            title: 'برای آدم‌های خاص، هدیه‌ای خاص',
            description:
              'با چند انتخاب ساده، هدیه‌ای متناسب با مناسبت، سلیقه و بودجه‌تان پیدا کنید.',
            actionLabel: 'پیدا کردن هدیه مناسب',
            note: '۳ مرحله ساده، بدون نیاز به ثبت‌نام',
            desktopMedia: homepageGift.images
              ? { ...media, url: `${MOCK_API_ORIGIN}/media/gift-intro-desktop.png` }
              : null,
            mobileMedia: homepageGift.images
              ? { ...media, url: `${MOCK_API_ORIGIN}/media/gift-intro-mobile.png` }
              : null,
            presets: activeGiftFixtures().map(({ slug, title }) => ({
              slug,
              title,
              media: null,
            })),
          }
        : null,
      primaryHeroSlides: campaignPlacements
        ? [
            {
              title: 'جشنوارهٔ نوروز',
              subtitle: null,
              actionHref: '/campaigns/nowruz',
              actionLabel: 'مشاهدهٔ جشنواره',
              contentColor: '#FFFFFF',
              media,
              mobileMedia: null,
            },
            {
              title: 'اسلاید عادی دوم',
              subtitle: null,
              actionHref: '/products',
              actionLabel: 'خرید نقره',
              contentColor: '#FFFFFF',
              media,
              mobileMedia: null,
            },
          ]
        : [],
      secondaryHero: null,
      newProducts: [product],
      featuredCategories: homepageGift.adjacent
        ? [{ ...catalogCategory, image: media, priority: 1 }]
        : [],
      popularProducts: homepageGift.adjacent ? [product] : [],
      featuredBrands: [],
      manufacturerCountriesEnabled: false,
      manufacturerCountries: [],
    });
  }

  if (request.method === 'GET' && url.pathname === '/api/v1/shipping/pricing/public') {
    return json(response, 200, {
      mode: 'FREE',
      baseCostToman: 0,
      thresholdToman: null,
      discountedCostToman: null,
    });
  }

  if (request.method === 'GET' && url.pathname === '/api/v1/shipping/options/public') {
    return json(response, 200, [
      {
        id: SHIPPING_CARRIER_ID,
        name: 'پست پیشتاز',
        subtitle: 'ارسال اقتصادی با پوشش سراسری کشور',
        logo: null,
        pricingMode: 'FREE',
        baseCostToman: 0,
        thresholdToman: null,
        discountedCostToman: null,
        serviceArea: 'NATIONWIDE',
      },
    ]);
  }

  if (request.method === 'GET' && url.pathname === '/api/v1/catalog/public/categories') {
    return json(response, 200, [catalogCategory, catalogChildCategory]);
  }

  if (request.method === 'GET' && url.pathname === '/api/v1/seo/sitemap') {
    const entity = ({ id, slug, seoCanonicalPath, seoNoIndex }) => ({
      id,
      slug,
      seoCanonicalPath: seoCanonicalPath ?? null,
      seoNoIndex: seoNoIndex ?? false,
      updatedAt: CREATED_AT,
      imageUrl: null,
    });
    return json(response, 200, {
      products: facetProducts.map(({ item }) => ({
        ...entity(item),
        brandId: item.brand.id,
        categoryIds: item.categories.map(({ id }) => id),
      })),
      categories: [catalogCategory, catalogChildCategory].map((category) => ({
        ...entity(category),
        parentId: category.parentId,
      })),
      brands: [catalogBrand, atelierBrand].map(entity),
      contentPages: [],
    });
  }

  if (request.method === 'GET' && url.pathname === '/api/v1/seo/redirects/resolve') {
    if (url.searchParams.get('path') === '/categories/rings-legacy') {
      return json(response, 200, { destinationPath: '/categories/rings', permanent: true });
    }
    if (
      ['/products/sold-out-ring-legacy', '/products/sold-out-ring-revised'].includes(
        url.searchParams.get('path'),
      )
    ) {
      return json(response, 200, { destinationPath: '/products/sold-out-ring', permanent: true });
    }
    return json(response, 404, { message: 'SEO redirect was not found.' });
  }

  if (request.method === 'GET' && url.pathname === '/api/v1/catalog/public/brands') {
    return json(response, 200, [catalogBrand, atelierBrand]);
  }

  if (request.method === 'GET' && url.pathname === '/api/v1/catalog/public/products') {
    const page = Number(url.searchParams.get('page') ?? '1');
    const pageSize = Number(url.searchParams.get('pageSize') ?? '24');
    return json(response, 200, {
      items: page === 1 ? [product] : page === 2 ? [seoProduct] : [],
      page,
      pageSize,
      total: pageSize + 1,
      totalPages: 2,
    });
  }

  if (request.method === 'GET' && url.pathname === '/api/v1/catalog/public/search/discovery') {
    return json(response, 200, { popular: ['انگشتر'], suggested: ['نقره'] });
  }

  if (request.method === 'POST' && url.pathname === '/api/v1/catalog/public/search/facets') {
    const result = facetedProducts(await body(request));
    if (catalogInteractionFixture) {
      result.facets.brands.push(
        ...Array.from({ length: 28 }, (_, index) => ({
          value: `interaction-brand-${index + 1}`,
          label: `برند آزمایشی ${index + 1}`,
          count: 1,
        })),
      );
    }
    return json(response, 200, result);
  }

  if (
    request.method === 'POST' &&
    url.pathname === '/api/v1/site-settings/public/gift-finder/recommendations'
  ) {
    if (homepageGift.disabled) return json(response, 404, { message: 'Gift finder is disabled.' });
    const { budget, minBudget = 1, page = 1, recipient } = await body(request);
    const price = product.salePriceToman;
    const items =
      minBudget <= price && (budget === undefined || budget >= price)
        ? [
            {
              ...product,
              defaultSalePriceToman: 1_200_000,
              matchedPriceToman: price,
              matchedVariantId: VARIANT_ID,
              section: 'best',
              match: recipient === 'women' ? 'matched' : 'neutral',
              reasons:
                recipient === 'women'
                  ? [{ group: 'recipient', match: 'direct', label: 'بانوان' }]
                  : [],
            },
          ]
        : [];
    return json(response, 200, {
      items: page === 1 ? items : [],
      page,
      pageSize: 12,
      total: items.length,
      totalPages: items.length,
      suggestedBudget: budget !== undefined && price > budget && price >= minBudget ? price : null,
    });
  }

  if (request.method === 'POST' && url.pathname === '/api/v1/orders/cart-review') {
    const { items } = await body(request);
    return json(response, 200, {
      lines: items.map(({ variantId, quantity, platingType }) =>
        variantId === VARIANT_ID
          ? {
              variantId,
              productSlug: product.slug,
              productName: product.name,
              variantLabel: 'RING-E2E-001',
              unitSalePriceToman: product.salePriceToman,
              unitCompareAtPriceToman: product.compareAtPriceToman,
              unitPlatingPriceToman: 0,
              platingLeadTimeDays: 0,
              platingType: platingType ?? null,
              quantity: Math.min(quantity, product.availableQuantity),
              maxQuantity: product.availableQuantity,
            }
          : null,
      ),
    });
  }

  if (request.method === 'POST' && url.pathname === '/api/v1/catalog/public/complements') {
    return json(response, 200, []);
  }

  if (request.method === 'POST' && url.pathname === '/api/v1/catalog/public/wishlist-review') {
    const { productIds } = await body(request);
    return json(response, 200, {
      items: [product, seoProduct, soldOutProduct]
        .filter(({ id }) => productIds.includes(id))
        .map(({ id, slug, name, salePriceToman, compareAtPriceToman }) => ({
          id,
          slug,
          name,
          salePriceToman,
          compareAtPriceToman,
        })),
    });
  }

  if (request.method === 'POST' && url.pathname === '/api/v1/growth-attribution/measurement') {
    const measurement = await body(request);
    if (typeof measurement?.stage !== 'string') {
      return json(response, 400, { message: 'A measurement stage is required.' });
    }
    measuredStages.add(measurement.stage);
    measurements.push(measurement);
    response.writeHead(204);
    return response.end();
  }

  if (request.method === 'GET' && url.pathname === '/api/v1/catalog/public/products/sized-ring') {
    return json(response, 200, {
      ...product,
      slug: 'sized-ring',
      seoCanonicalPath: '/products/sized-ring',
      categories: [catalogCategory],
      sizeMode: 'SIZED',
      variants: ['۵۲', '۵۴'].map((label, index) => ({
        ...product.variants[0],
        id: index === 0 ? VARIANT_ID : '20000000-0000-4000-8000-000000000002',
        salePriceToman: 8_500_000 + index * 100_000,
        size: {
          label,
          group: { code: 'RING', selectionLabel: 'اندازه انگشتر', cartLabel: 'سایز' },
        },
      })),
    });
  }

  if (request.method === 'GET' && url.pathname === '/api/v1/catalog/public/products/silver-ring') {
    const item = catalogInteractionFixture
      ? {
          ...product,
          media: [
            media,
            ...galleryImages.map(({ name, altText, width, height }) => ({
              url: `${MOCK_API_ORIGIN}/media/gallery-${name}.png`,
              mimeType: 'image/png',
              altText,
              width,
              height,
            })),
          ],
        }
      : product;
    return json(
      response,
      200,
      url.searchParams.get('checkoutStockOnly') === 'true'
        ? {
            ...item,
            variants: item.variants.map((variant) => ({
              ...variant,
              salePriceToman: product.salePriceToman,
              checkoutAvailableQuantity: variant.availableQuantity,
            })),
          }
        : item,
    );
  }

  if (
    request.method === 'GET' &&
    url.pathname === '/api/v1/catalog/public/products/festival-offer-ring'
  ) {
    return json(response, 200, festivalOfferProduct());
  }

  if (
    request.method === 'GET' &&
    url.pathname === '/api/v1/catalog/public/products/sold-out-ring'
  ) {
    return json(response, 200, soldOutProduct);
  }

  if (
    request.method === 'GET' &&
    url.pathname === `/api/v1/catalog/public/products/${seoProduct.slug}`
  ) {
    return json(response, 200, seoProduct);
  }

  if (
    request.method === 'GET' &&
    (url.pathname === '/api/v1/catalog/public/products/silver-ring/related' ||
      url.pathname === '/api/v1/catalog/public/products/sold-out-ring/related' ||
      url.pathname === `/api/v1/catalog/public/products/${seoProduct.slug}/related`)
  ) {
    const page = Number.parseInt(url.searchParams.get('page') ?? '1', 10);
    const pageSize = Number.parseInt(url.searchParams.get('pageSize') ?? '8', 10);

    return json(response, 200, {
      items: [],
      page,
      pageSize,
      total: 0,
      totalPages: 0,
    });
  }

  if (request.method === 'GET' && url.pathname === '/api/v1/guide/public/topics') {
    return json(response, 200, [guideTopic]);
  }

  if (request.method === 'GET' && url.pathname === '/api/v1/guide/public/articles') {
    const page = Number.parseInt(url.searchParams.get('page') ?? '1', 10);
    const limit = Number.parseInt(url.searchParams.get('limit') ?? '12', 10);
    const items = url.searchParams.has('q') ? [] : [guideSummary, relatedGuideSummary];
    return json(response, 200, {
      items,
      page,
      limit,
      total: items.length,
      totalPages: items.length ? 1 : 0,
    });
  }

  if (request.method === 'GET' && url.pathname === '/api/v1/guide/public/articles/silver-care') {
    return json(response, 200, guideArticle);
  }

  if (request.method === 'GET' && url.pathname === '/api/v1/guide/public/articles/gift-guide') {
    return json(response, 200, {
      ...guideArticle,
      slug: 'gift-guide',
      title: 'چطور هدیه انتخاب کنیم؟',
      seoCanonicalPath: '/guide/gift-guide',
    });
  }

  if (request.method === 'GET' && url.pathname === '/api/v1/guide/public/related-articles') {
    return json(response, 200, [guideSummary]);
  }

  if (request.method === 'POST' && url.pathname === '/api/v1/auth/otp/request') {
    const payload = await body(request);
    if (
      payload.phone !== PHONE &&
      !(ADMIN_SMOKE && adminAccounts.some(({ user }) => user.phone === payload.phone))
    ) {
      return json(response, 400, { message: 'Invalid test phone.' });
    }
    return json(response, 202, {
      challengeId: '70000000-0000-4000-8000-000000000001',
      expiresAt: new Date(Date.now() + 120_000).toISOString(),
    });
  }

  if (request.method === 'POST' && url.pathname === '/api/v1/auth/otp/verify') {
    const payload = await body(request);
    const adminLogin =
      ADMIN_SMOKE && adminAccounts.find(({ user }) => user.phone === payload.phone);
    if ((!adminLogin && payload.phone !== PHONE) || payload.code !== OTP_CODE) {
      return json(response, 401, { message: 'Invalid test OTP.' });
    }
    return json(response, 200, {
      tokenType: 'Bearer',
      accessToken: adminLogin ? adminLogin.token : ACCESS_TOKEN,
      expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
      user: adminLogin
        ? adminLogin.user
        : { id: '80000000-0000-4000-8000-000000000001', phone: PHONE },
    });
  }

  if (request.method === 'GET' && url.pathname === '/api/v1/auth/me') {
    if (!requireAuthentication(request, response)) return;
    return json(response, 200, {
      id: '80000000-0000-4000-8000-000000000001',
      phone: PHONE,
    });
  }

  if (request.method === 'GET' && url.pathname === '/api/v1/profile') {
    if (!requireAuthentication(request, response)) return;
    return json(response, 200, {
      id: '80000000-0000-4000-8000-000000000001',
      phone: PHONE,
      firstName: 'خریدار',
      lastName: 'آزمایشی',
      createdAt: CREATED_AT,
      updatedAt: CREATED_AT,
    });
  }

  if (request.method === 'GET' && url.pathname === '/api/v1/orders/me/count') {
    if (!requireAuthentication(request, response)) return;
    const { id, status, payment } = order();
    const active = ['PENDING_PAYMENT', 'PAID', 'PROCESSING', 'SHIPPED'].includes(status);
    return json(response, 200, {
      count: 1,
      activeCount: active ? 1 : 0,
      latestActive: active ? { id, status, paymentStatus: payment?.status ?? null } : null,
    });
  }

  if (request.method === 'GET' && url.pathname === '/api/v1/orders/me') {
    if (!requireAuthentication(request, response)) return;
    return json(response, 200, [order()]);
  }

  if (request.method === 'GET' && url.pathname === '/api/v1/profile/addresses') {
    if (!requireAuthentication(request, response)) return;
    return json(response, 200, [address]);
  }

  if (request.method === 'GET' && url.pathname === '/api/v1/payments/card-to-card/settings') {
    if (!requireAuthentication(request, response)) return;
    return json(response, 200, {
      enabled: true,
      cardNumber: '6037991234567890',
      ibanNumber: '820540102680020817909002',
      holderName: 'گالری حمدیان',
      bankName: 'بانک ملی',
    });
  }

  const purchaseRewardEstimatePath = '/api/v1/orders/purchase-reward-estimate';
  if (
    request.method === 'POST' &&
    (url.pathname === purchaseRewardEstimatePath ||
      url.pathname === `${purchaseRewardEstimatePath}/public`)
  ) {
    if (url.pathname === purchaseRewardEstimatePath && !requireAuthentication(request, response)) {
      return;
    }
    return json(response, 200, { estimatedRewardToman: 0 });
  }

  if (request.method === 'POST' && url.pathname === '/api/v1/orders') {
    if (!requireAuthentication(request, response)) return;
    const payload = await body(request);
    const item = payload.items?.[0];
    if (
      payload.userAddressId !== ADDRESS_ID ||
      payload.shippingCarrierId !== SHIPPING_CARRIER_ID ||
      item?.variantId !== VARIANT_ID ||
      item.quantity !== 1
    ) {
      return json(response, 400, { message: 'Unexpected E2E order payload.' });
    }
    if (!orderCreated) orderCreatedAt = new Date().toISOString();
    orderCreated = true;
    return json(response, 201, order());
  }

  if (
    request.method === 'POST' &&
    url.pathname === `/api/v1/payments/orders/${ORDER_ID}/card-to-card/receipt`
  ) {
    if (!requireAuthentication(request, response)) return;
    if (!orderCreated) return json(response, 409, { message: 'Order has not been created.' });
    if (!(request.headers['content-type'] ?? '').startsWith('multipart/form-data;')) {
      return json(response, 415, { message: 'Receipt must use multipart form data.' });
    }
    for await (const chunk of request) {
      // Drain the multipart upload; payload details are validated by component tests.
      void chunk;
    }
    receiptSubmitted = true;
    return json(response, 201, {
      orderId: ORDER_ID,
      status: 'AWAITING_REVIEW',
      receiptUploadedAt: PAID_AT,
    });
  }

  if (
    request.method === 'POST' &&
    url.pathname === `/api/v1/payments/orders/${ORDER_ID}/initiate`
  ) {
    if (!requireAuthentication(request, response)) return;
    if (!orderCreated) return json(response, 409, { message: 'Order has not been created.' });
    const payload = await body(request);
    if (typeof payload.idempotencyKey !== 'string' || payload.idempotencyKey.length < 8) {
      return json(response, 400, { message: 'Invalid idempotency key.' });
    }
    return json(response, 201, {
      attemptId: ATTEMPT_ID,
      status: 'REDIRECTED',
      authority: 'E2E-AUTHORITY',
      paymentUrl: `${MOCK_API_ORIGIN}/gateway?attemptId=${ATTEMPT_ID}`,
      alreadyPaid: false,
      reconciliationRequired: false,
      reconciled: false,
    });
  }

  if (request.method === 'GET' && url.pathname === '/gateway') {
    if (url.searchParams.get('attemptId') !== ATTEMPT_ID) {
      return json(response, 404, { message: 'Payment attempt not found.' });
    }
    return gateway(response, ATTEMPT_ID);
  }

  if (request.method === 'GET' && url.pathname === `/api/v1/payments/callback/${ATTEMPT_ID}`) {
    if (url.searchParams.get('Authority') !== 'E2E-AUTHORITY') {
      return json(response, 400, { success: false, orderId: ORDER_ID });
    }
    if (!paymentConfirmed) paymentConfirmedAt = new Date().toISOString();
    paymentConfirmed = true;
    return json(response, 200, {
      success: true,
      orderId: ORDER_ID,
      reconciliationRequired: false,
      reconciled: false,
    });
  }

  if (request.method === 'GET' && url.pathname === `/api/v1/orders/me/${ORDER_ID}`) {
    if (!requireAuthentication(request, response)) return;
    if (!orderCreated) return json(response, 404, { message: 'Order not found.' });
    return json(response, 200, order());
  }

  if (request.method === 'GET' && url.pathname === `/api/v1/orders/me/${ORDER_ID}/invoice`) {
    if (!requireAuthentication(request, response)) return;
    if (!orderCreated) return json(response, 404, { message: 'Order not found.' });
    response.writeHead(200, {
      'Content-Type': 'application/pdf',
      'Content-Disposition': 'inline; filename="invoice-HS-E2E-1001.pdf"',
    });
    return response.end('%PDF-1.4\n% E2E response fixture\n%%EOF\n');
  }

  return json(response, 404, { message: `No E2E fixture for ${request.method} ${url.pathname}` });
}

const server = createServer((request, response) => {
  handler(request, response).catch((error) => {
    console.error('E2E mock request failed:', error instanceof Error ? error.message : 'unknown');
    if (!response.headersSent) json(response, 500, { message: 'E2E mock request failed.' });
    else response.end();
  });
});

server.listen(PORT, HOST, () => {
  console.log(`Storefront E2E mock API listening on ${MOCK_API_ORIGIN}`);
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => server.close(() => process.exit(0)));
}
