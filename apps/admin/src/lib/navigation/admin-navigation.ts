import {
  hasAllAdminPermissions,
  type AdminCurrentUser,
  type AdminPermission,
  type AdminRole,
} from '@/lib/auth/access-control';
import { campaignSectionPaths } from '@/lib/campaigns/campaign-routes';

export type AdminNavigationIcon =
  | 'dashboard'
  | 'orders'
  | 'products'
  | 'inventory'
  | 'plating'
  | 'fulfillment'
  | 'alerts'
  | 'finance'
  | 'suppliers'
  | 'content'
  | 'users'
  | 'settings'
  | 'audit'
  | 'gift'
  | 'megaphone'
  | 'calendar'
  | 'clipboard'
  | 'tracking';

export type AdminNavigationItem = Readonly<{
  id: string;
  label: string;
  shortLabel: string;
  href: string;
  icon: AdminNavigationIcon;
  description: string;
  roadmapStage: number;
  relatedPaths?: readonly string[];
}>;

export type AdminNavigationGroup = Readonly<{
  id: string;
  label: string;
  icon?: AdminNavigationIcon;
  items: readonly AdminNavigationItem[];
}>;

type AdminNavigationDefinition = AdminNavigationItem &
  Readonly<{
    permissions: readonly AdminPermission[];
    roles?: readonly AdminRole[];
  }>;

type AdminNavigationGroupDefinition = Readonly<{
  id: string;
  label: string;
  icon?: AdminNavigationIcon;
  items: readonly AdminNavigationDefinition[];
}>;

const NAVIGATION_DEFINITIONS = [
  {
    id: 'overview',
    label: 'نمای کلی',
    items: [
      {
        id: 'dashboard',
        label: 'داشبورد عملیات',
        shortLabel: 'داشبورد',
        href: '/',
        icon: 'dashboard',
        description: 'شاخص‌ها، هشدارها و صف‌های مهم',
        roadmapStage: 4,
        permissions: [],
      },
      {
        id: 'alerts',
        label: 'هشدارهای عملیاتی',
        shortLabel: 'هشدارها',
        href: '/alerts',
        icon: 'alerts',
        description: 'موارد حساس، escalation و پیگیری',
        roadmapStage: 25,
        permissions: ['orders.read'],
      },
      {
        id: 'incidents',
        label: 'مدیریت رخدادها',
        shortLabel: 'رخدادها',
        href: '/incidents',
        icon: 'alerts',
        description: 'تخصیص، یادداشت و timeline رخدادها',
        roadmapStage: 26,
        permissions: ['orders.read'],
      },
    ],
  },
  {
    id: 'commerce',
    label: 'فروش و کالا',
    items: [
      {
        id: 'orders',
        label: 'سفارش‌ها',
        shortLabel: 'سفارش‌ها',
        href: '/orders',
        icon: 'orders',
        description: 'بررسی و عملیات سفارش',
        roadmapStage: 15,
        permissions: ['orders.read'],
      },
      {
        id: 'products',
        label: 'محصولات',
        shortLabel: 'محصولات',
        href: '/products',
        icon: 'products',
        description: 'اطلاعات پایه و تصاویر محصولات',
        roadmapStage: 5,
        permissions: ['catalog.read'],
      },
      {
        id: 'product-imports',
        label: 'ورود محصولات تأمین‌کنندگان',
        shortLabel: 'ورود محصولات',
        href: '/product-imports',
        icon: 'products',
        description: 'خزش، بازبینی و آماده‌سازی محصولات تأمین‌کنندگان',
        roadmapStage: 5,
        permissions: ['catalog.read'],
      },
      {
        id: 'variants',
        label: 'تنوع و سایزبندی',
        shortLabel: 'تنوع‌ها',
        href: '/variants',
        icon: 'products',
        description: 'مدیریت SKU، سایز، وزن و وضعیت تنوع‌ها',
        roadmapStage: 6,
        permissions: ['catalog.read'],
      },
      {
        id: 'categories',
        label: 'دسته‌بندی‌ها',
        shortLabel: 'دسته‌ها',
        href: '/categories',
        icon: 'products',
        description: 'ساختار، ترتیب و تصاویر دسته‌بندی‌ها',
        roadmapStage: 8,
        permissions: ['catalog.read'],
      },
      {
        id: 'catalog-attributes',
        label: 'ویژگی‌های کاتالوگ',
        shortLabel: 'ویژگی‌ها',
        href: '/catalog-attributes',
        icon: 'products',
        description: 'تعریف ویژگی‌های نوع‌دار و دامنهٔ دسته‌ها',
        roadmapStage: 8,
        permissions: ['catalog.read'],
      },
      {
        id: 'brands',
        label: 'برندها و کشورها',
        shortLabel: 'برندها',
        href: '/brands',
        icon: 'products',
        description: 'برند، کشور سازنده، تصویر و وضعیت',
        roadmapStage: 9,
        permissions: ['catalog.read'],
      },
      {
        id: 'plating-settings',
        label: 'تنظیمات آبکاری',
        shortLabel: 'آبکاری محصول',
        href: '/plating-settings',
        icon: 'plating',
        description: 'نرخ، زمان و گزینه‌های آبکاری محصول',
        roadmapStage: 10,
        permissions: ['pricing.read'],
      },
      {
        id: 'pricing',
        label: 'مدیریت قیمت‌گذاری',
        shortLabel: 'قیمت‌گذاری',
        href: '/pricing',
        icon: 'finance',
        description: 'قیمت فروش، تخفیف و تاریخچه تغییرات',
        roadmapStage: 14,
        permissions: ['pricing.read'],
      },
      {
        id: 'inventory',
        label: 'انبار و موجودی',
        shortLabel: 'انبار',
        href: '/inventory',
        icon: 'inventory',
        description: 'موجودی، رزرو و اصلاحات',
        roadmapStage: 11,
        permissions: ['inventory.read'],
      },
      {
        id: 'inventory-alerts',
        label: 'هشدار موجودی',
        shortLabel: 'هشدار موجودی',
        href: '/inventory-alerts',
        icon: 'alerts',
        description: 'کمبود، ناموجودی و تقاضای اطلاع‌رسانی',
        roadmapStage: 12,
        permissions: ['inventory.read'],
      },
    ],
  },
  {
    id: 'operations',
    label: 'عملیات اجرایی',
    items: [
      {
        id: 'shipping',
        label: 'مدیریت ارسال',
        shortLabel: 'ارسال',
        href: '/shipping',
        icon: 'fulfillment',
        description: 'ساخت مرسوله، رهگیری و timeline',
        roadmapStage: 17,
        permissions: ['orders.read'],
      },
      {
        id: 'plating',
        label: 'صف آبکاری',
        shortLabel: 'آبکاری',
        href: '/plating',
        icon: 'plating',
        description: 'شروع، تکمیل و کنترل SLA',
        roadmapStage: 23,
        permissions: ['orders.read'],
      },
      {
        id: 'fulfillment',
        label: 'تکمیل سفارش‌ها',
        shortLabel: 'تکمیل سفارش',
        href: '/fulfillment',
        icon: 'fulfillment',
        description: 'آماده‌سازی، آبکاری، ارسال و تحویل یکپارچه',
        roadmapStage: 24,
        permissions: ['orders.read'],
      },
      {
        id: 'returns',
        label: 'مدیریت مرجوعی',
        shortLabel: 'مرجوعی',
        href: '/returns',
        icon: 'orders',
        description: 'درخواست، دریافت و تعیین تکلیف اقلام',
        roadmapStage: 27,
        permissions: ['orders.read'],
      },
    ],
  },
  {
    id: 'finance',
    label: 'مالی و تأمین',
    items: [
      {
        id: 'payment-gateways',
        label: 'شیوه‌های پرداخت',
        shortLabel: 'پرداخت',
        href: '/payment-gateways',
        icon: 'settings',
        description: 'فعال‌سازی زرین‌پال، زیبال و بانک ملت',
        roadmapStage: 18,
        permissions: ['settings.read'],
      },
      {
        id: 'transactions',
        label: 'مدیریت تراکنش‌ها',
        shortLabel: 'تراکنش‌ها',
        href: '/transactions',
        icon: 'finance',
        description: 'تلاش‌های پرداخت، خطاها و verification',
        roadmapStage: 19,
        permissions: ['finance.read'],
      },
      {
        id: 'reconciliations',
        label: 'مغایرت‌های پرداخت',
        shortLabel: 'مغایرت',
        href: '/reconciliations',
        icon: 'finance',
        description: 'بررسی، تطبیق و رفع مغایرت‌های درگاه',
        roadmapStage: 20,
        permissions: ['finance.read'],
      },
      {
        id: 'refunds',
        label: 'مدیریت بازپرداخت',
        shortLabel: 'بازپرداخت',
        href: '/refunds',
        icon: 'finance',
        description: 'درخواست، تأیید و کنترل بازپرداخت‌ها',
        roadmapStage: 21,
        permissions: ['finance.read'],
      },
      {
        id: 'payments',
        label: 'بازیابی پرداخت',
        shortLabel: 'بازیابی',
        href: '/payments',
        icon: 'finance',
        description: 'بررسی و تعیین تکلیف شروع پرداخت نامشخص',
        roadmapStage: 22,
        permissions: ['finance.read'],
      },
      {
        id: 'supplier-credits',
        label: 'اعتبار تأمین‌کنندگان',
        shortLabel: 'اعتبار تأمین',
        href: '/supplier-credits',
        icon: 'suppliers',
        description: 'اعتبارهای ناشی از مرجوعی تأمین‌کننده',
        roadmapStage: 28,
        permissions: ['finance.read'],
      },
      {
        id: 'supplier-payables',
        label: 'بدهی تأمین‌کنندگان',
        shortLabel: 'بدهی تأمین',
        href: '/supplier-payables',
        icon: 'suppliers',
        description: 'بدهی‌ها، دوره‌ها و وضعیت تسویه',
        roadmapStage: 29,
        permissions: ['finance.read'],
      },
      {
        id: 'supplier-settlements',
        label: 'دوره‌های تسویه تأمین',
        shortLabel: 'تسویه تأمین',
        href: '/supplier-settlements',
        icon: 'suppliers',
        description: 'ایجاد batch، اعمال اعتبار و ثبت پرداخت',
        roadmapStage: 30,
        permissions: ['finance.read'],
      },
      {
        id: 'finance',
        label: 'گزارش‌های مالی',
        shortLabel: 'مالی',
        href: '/finance',
        icon: 'finance',
        description: 'گزارش درآمد، هزینه و سود',
        roadmapStage: 31,
        permissions: ['finance.read'],
      },
      {
        id: 'wallet-reconciliation',
        label: 'تطبیق مالی کیف پول',
        shortLabel: 'تطبیق کیف پول',
        href: '/reward-policies/maintenance',
        icon: 'finance',
        description: 'تعهدات، مانده‌ها و مغایرت‌های کیف پول',
        roadmapStage: 31,
        permissions: ['finance.read'],
      },
      {
        id: 'suppliers',
        label: 'تأمین‌کنندگان',
        shortLabel: 'تأمین',
        href: '/suppliers',
        icon: 'suppliers',
        description: 'بدهی، اعتبار و تسویه',
        roadmapStage: 13,
        permissions: ['pricing.read'],
      },
    ],
  },
  {
    id: 'customer-club',
    label: 'باشگاه مشتریان',
    items: [
      {
        id: 'customer-club',
        label: 'داشبورد باشگاه',
        shortLabel: 'باشگاه',
        href: '/customer-club',
        icon: 'dashboard',
        description: 'نمای کلی باشگاه مشتریان',
        roadmapStage: 31,
        permissions: ['finance.read'],
      },
      {
        id: 'reward-policies',
        label: 'پاداش خرید',
        shortLabel: 'پاداش',
        href: '/reward-policies',
        icon: 'finance',
        description: 'زمان‌بندی فعال‌سازی و انقضای پاداش',
        roadmapStage: 31,
        permissions: ['finance.read'],
      },
      {
        id: 'club-referrals',
        label: 'معرفی دوستان',
        shortLabel: 'معرفی',
        href: '/reward-policies/referrals',
        icon: 'users',
        description: 'سیاست معرف و معرفی‌شونده',
        roadmapStage: 31,
        permissions: ['finance.read'],
      },
      {
        id: 'club-wallet',
        label: 'کیف پول مشتری',
        shortLabel: 'کیف پول',
        href: '/reward-policies/wallet-operations',
        icon: 'finance',
        description: 'جست‌وجوی مشتری و جزئیات اعتبار',
        roadmapStage: 31,
        permissions: ['finance.read'],
      },
      {
        id: 'club-policy-history',
        label: 'سیاست‌ها و تاریخچه',
        shortLabel: 'سیاست‌ها',
        href: '/reward-policies/history',
        icon: 'audit',
        description: 'مرور نسخه‌های سیاست پاداش خرید',
        roadmapStage: 31,
        permissions: ['finance.read'],
      },
      {
        id: 'club-operations',
        label: 'مرکز عملیات باشگاه',
        shortLabel: 'عملیات باشگاه',
        href: '/reward-policies/rollout',
        icon: 'alerts',
        description: 'وضعیت انتشار، صدور و صف پردازش',
        roadmapStage: 31,
        permissions: ['finance.read'],
      },
      {
        id: 'club-referral-risk',
        label: 'بررسی ریسک معرفی',
        shortLabel: 'ریسک معرفی',
        href: '/reward-policies/referral-risk',
        icon: 'alerts',
        description: 'صف پرونده‌ها و سیاست سیگنال‌ها',
        roadmapStage: 31,
        permissions: ['finance.read'],
      },
      {
        id: 'club-loyalty-report',
        label: 'گزارش وفاداری',
        shortLabel: 'وفاداری',
        href: '/reward-policies/loyalty-report',
        icon: 'finance',
        description: 'گردش اعتبار، روند صدور و مصرف و سهم منابع',
        roadmapStage: 31,
        permissions: ['finance.read'],
      },
      {
        id: 'club-reports',
        label: 'گزارش پاداش معرفی',
        shortLabel: 'گزارش باشگاه',
        href: '/reward-policies/referral-grants',
        icon: 'finance',
        description: 'مبالغ و وضعیت پاداش‌های معرفی',
        roadmapStage: 31,
        permissions: ['finance.read'],
      },
      {
        id: 'club-simulator',
        label: 'شبیه‌ساز مشترک',
        shortLabel: 'شبیه‌ساز',
        href: '/reward-policies/simulator',
        icon: 'settings',
        description: 'شبیه‌سازی سیاست‌های فروش و اعتبار',
        roadmapStage: 31,
        permissions: ['finance.read'],
      },
    ],
  },
  {
    id: 'marketing',
    label: 'بازاریابی و کمپین‌ها',
    items: [
      {
        id: 'campaigns',
        label: 'نمای کلی بازاریابی',
        shortLabel: 'کمپین‌ها',
        href: '/campaigns',
        icon: 'content',
        description: 'جشنواره‌ها، پیشنهادهای فروش و کمپین‌های بازاریابی',
        roadmapStage: 32,
        permissions: ['settings.read'],
      },
      {
        id: 'festivals',
        label: 'جشنواره‌های فروش',
        shortLabel: 'جشنواره‌ها',
        href: campaignSectionPaths.festivals,
        icon: 'content',
        description: 'طراحی و مدیریت جشنواره‌های فروشگاه',
        roadmapStage: 32,
        permissions: ['settings.read'],
      },
      {
        id: 'sales-campaigns',
        label: 'کمپین‌های فروش',
        shortLabel: 'کمپین‌های فروش',
        href: campaignSectionPaths.sales,
        icon: 'content',
        description: 'کمپین‌ها و پیشنهادهای فروش',
        roadmapStage: 32,
        permissions: ['settings.read'],
      },
      {
        id: 'marketing-campaigns',
        label: 'کمپین‌های بازاریابی',
        shortLabel: 'کمپین‌های بازاریابی',
        href: campaignSectionPaths.marketing,
        icon: 'content',
        description: 'فعالیت‌های بازاریابی و هزینه‌های تبلیغات',
        roadmapStage: 32,
        permissions: ['settings.read'],
      },
      {
        id: 'campaign-links',
        label: 'لینک‌های ردیابی',
        shortLabel: 'لینک‌های ردیابی',
        href: '/campaigns/links',
        icon: 'content',
        description: 'ساخت لینک ردیابی برای کانال‌های بازاریابی',
        roadmapStage: 32,
        permissions: ['settings.read', 'settings.write'],
      },
      {
        id: 'growth',
        label: 'گزارش‌های بازاریابی و رشد',
        shortLabel: 'رشد',
        href: '/growth',
        icon: 'finance',
        description: 'مسیر خرید، فروش قطعی و هزینهٔ کمپین‌ها',
        roadmapStage: 31,
        permissions: ['finance.read'],
      },
    ],
  },
  {
    id: 'management',
    label: 'مدیریت سامانه',
    items: [
      {
        id: 'content',
        label: 'محتوا و سایت',
        shortLabel: 'محتوا',
        href: '/content',
        icon: 'content',
        description: 'درباره ما، خدمات، تماس و قوانین',
        roadmapStage: 33,
        permissions: ['cms.read'],
      },
      {
        id: 'knowledge',
        label: 'دانستنی‌ها',
        shortLabel: 'دانستنی‌ها',
        href: '/knowledge',
        icon: 'content',
        description: 'راهنمای خرید، پاسخ پرسش‌ها و محتوای آموزشی',
        roadmapStage: 40,
        permissions: ['cms.read'],
      },
      {
        id: 'users',
        label: 'کاربران و دسترسی',
        shortLabel: 'کاربران',
        href: '/users',
        icon: 'users',
        description: 'حساب‌ها، وضعیت و نشست‌های فعال',
        roadmapStage: 34,
        permissions: ['users.read'],
      },
      {
        id: 'roles',
        label: 'نقش‌ها و دسترسی‌ها',
        shortLabel: 'نقش‌ها',
        href: '/roles',
        icon: 'users',
        description: 'ماتریس نقش‌ها و permissionهای سامانه',
        roadmapStage: 35,
        permissions: ['users.read'],
      },
      {
        id: 'order-notifications',
        label: 'اعلان سفارش مدیران',
        shortLabel: 'اعلان سفارش',
        href: '/order-notifications',
        icon: 'alerts',
        description: 'اتصال تلگرام و بله ادمین‌ها و مدیران',
        roadmapStage: 39,
        permissions: ['settings.write'],
        roles: ['MANAGER'],
      },
      {
        id: 'notification-outbox',
        label: 'صف ارسال اعلان‌ها',
        shortLabel: 'Outbox',
        href: '/notification-outbox',
        icon: 'alerts',
        description: 'خطاهای ارسال، retry و recovery',
        roadmapStage: 36,
        permissions: ['orders.read'],
      },
      {
        id: 'shipping-settings',
        label: 'تنظیمات ارسال',
        shortLabel: 'تنظیمات ارسال',
        href: '/shipping-settings',
        icon: 'settings',
        description: 'هزینه و اطلاعات شرکت حمل',
        roadmapStage: 38,
        permissions: ['settings.read'],
      },
      {
        id: 'settings',
        label: 'تنظیمات سامانه',
        shortLabel: 'تنظیمات',
        href: '/settings',
        icon: 'settings',
        description: 'تنظیمات حساس کسب‌وکار',
        roadmapStage: 32,
        permissions: ['settings.read'],
      },
      {
        id: 'finance-accounts',
        label: 'حساب‌های مالی',
        shortLabel: 'حساب‌های مالی',
        href: '/settings/finance-accounts',
        icon: 'settings',
        description: 'حساب‌ها و پیش‌فرض‌های گردش مالی',
        roadmapStage: 32,
        permissions: ['finance.read'],
      },
      {
        id: 'finance-opening',
        label: 'افتتاحیهٔ حسابداری',
        shortLabel: 'افتتاحیهٔ حسابداری',
        href: '/settings/accounting-opening',
        icon: 'settings',
        description: 'تاریخ شروع و مانده‌های اولیه',
        roadmapStage: 32,
        permissions: ['finance.read'],
      },
      {
        id: 'gift-finder',
        label: 'راهنمای انتخاب هدیه',
        shortLabel: 'انتخاب هدیه',
        href: '/gift-finder',
        icon: 'settings',
        description: 'مدیریت گزینه‌ها و بودجهٔ انتخاب هدیه',
        roadmapStage: 32,
        permissions: ['settings.read'],
      },
      {
        id: 'seo',
        label: 'عملکرد جست‌وجو',
        shortLabel: 'سئو',
        href: '/seo',
        icon: 'content',
        description: 'روند نمایش و کلیک در گوگل',
        roadmapStage: 32,
        permissions: ['settings.read'],
      },
      {
        id: 'audit',
        label: 'گزارش فعالیت',
        shortLabel: 'Audit',
        href: '/audit',
        icon: 'audit',
        description: 'ردیابی عملیات حساس',
        roadmapStage: 37,
        permissions: ['audit.read'],
      },
    ],
  },
] as const satisfies readonly AdminNavigationGroupDefinition[];

type LegacyItemId = (typeof NAVIGATION_DEFINITIONS)[number]['items'][number]['id'];

function toNavigationItem(item: AdminNavigationDefinition): AdminNavigationItem {
  return {
    id: item.id,
    label: item.label,
    shortLabel: item.shortLabel,
    href: item.href,
    icon: item.icon,
    description: item.description,
    roadmapStage: item.roadmapStage,
    ...(item.relatedPaths ? { relatedPaths: item.relatedPaths } : {}),
  };
}

const itemsById = new Map<LegacyItemId, AdminNavigationDefinition>();
for (const group of NAVIGATION_DEFINITIONS) {
  for (const item of group.items) itemsById.set(item.id, item);
}

function existing(
  id: LegacyItemId,
  patch: Partial<
    Pick<AdminNavigationItem, 'label' | 'shortLabel' | 'description' | 'relatedPaths' | 'icon'>
  > = {},
): AdminNavigationDefinition {
  const item = itemsById.get(id);
  if (!item) throw new Error('Missing navigation item ' + id);
  return { ...item, ...patch };
}

const SOF_NAVIGATION = [
  {
    id: 'overview',
    label: 'نمای کلی',
    icon: 'dashboard',
    items: [existing('dashboard'), existing('alerts'), existing('incidents')],
  },
  {
    id: 'orders',
    label: 'سفارش‌ها',
    icon: 'orders',
    items: [
      existing('orders'),
      existing('returns'),
      {
        id: 'social-order-create',
        label: 'ثبت سفارش سوشال',
        shortLabel: 'ثبت سوشال',
        href: '/orders/social/new',
        icon: 'orders',
        description: 'ثبت سفارش اینستاگرام، تلگرام، واتساپ و بله',
        roadmapStage: 15,
        permissions: ['orders.social.write'],
      },
    ],
  },
  {
    id: 'operations',
    label: 'تأمین و ارسال',
    icon: 'fulfillment',
    items: [
      existing('fulfillment', {
        label: 'تکمیل سفارش‌ها',
        description: 'صف تأمین، ثبت ارسال و دسترسی به ابزارهای مرسوله',
        relatedPaths: ['/shipping', '/plating'],
      }),
      {
        id: 'order-planning',
        label: 'برنامه‌ریزی سفارش‌ها',
        shortLabel: 'برنامه‌ریزی',
        href: '/fulfillment/planning',
        icon: 'calendar',
        description: 'تقویم و موعدهای تأمین و ارسال',
        roadmapStage: 24,
        permissions: ['orders.read'],
      },
      {
        id: 'purchase-list',
        label: 'فهرست خرید روزانه',
        shortLabel: 'فهرست خرید',
        href: '/fulfillment/purchase-list',
        icon: 'clipboard',
        description: 'اقلام موردنیاز به تفکیک تأمین‌کننده',
        roadmapStage: 24,
        permissions: ['orders.read'],
      },
      {
        id: 'tracking',
        label: 'پیگیری مرسولات',
        shortLabel: 'رهگیری',
        href: '/fulfillment/tracking',
        icon: 'tracking',
        description: 'پیگیری فعال و تاریخچه مرسولات',
        roadmapStage: 24,
        permissions: ['orders.read'],
      },
      existing('suppliers'),
    ],
  },
  {
    id: 'catalog',
    label: 'کالا',
    icon: 'products',
    items: [
      existing('products'),
      existing('product-imports'),
      existing('variants'),
      existing('categories'),
      existing('catalog-attributes'),
      existing('brands'),
      existing('pricing'),
      existing('inventory'),
      {
        id: 'dedicated-inventory',
        label: 'موجودی اختصاصی',
        shortLabel: 'موجودی اختصاصی',
        href: '/inventory/dedicated',
        icon: 'inventory',
        description: 'ثبت وزن و بهای واقعی اقلام اختصاصی گالری',
        roadmapStage: 44,
        permissions: ['inventory.read'],
      },
      existing('inventory-alerts'),
    ],
  },
  {
    id: 'finance',
    label: 'مالی و حسابداری',
    icon: 'finance',
    items: [
      existing('finance', { label: 'داشبورد مالی' }),
      existing('transactions', {
        label: 'تراکنش‌ها و پرداخت‌ها',
        description: 'تراکنش، مغایرت، بازیابی پرداخت و تطبیق کیف پول',
        relatedPaths: ['/reconciliations', '/payments', '/reward-policies/maintenance'],
      }),
      existing('refunds'),
      {
        id: 'supplier-transfers',
        label: 'واریزی تأمین‌کنندگان',
        shortLabel: 'واریزی تأمین',
        href: '/supplier-transfers',
        icon: 'suppliers',
        description: 'ثبت واریزی، برگشت وجه و گزارش دوره‌ای',
        roadmapStage: 30,
        permissions: ['finance.read'],
      },
      {
        id: 'plating-expenses',
        label: 'هزینه‌های آبکاری',
        shortLabel: 'هزینهٔ آبکاری',
        href: '/plating-expenses',
        icon: 'plating',
        description: 'ثبت و گزارش هزینه‌های تجمیعی آبکاری',
        roadmapStage: 31,
        permissions: ['finance.read'],
      },
      {
        id: 'current-expenses',
        label: 'هزینه‌های جاری',
        shortLabel: 'هزینه جاری',
        href: '/current-expenses',
        icon: 'finance',
        description: 'ثبت مخارج کاری، مدیریت دسته‌ها و یادآوری پرداخت',
        roadmapStage: 32,
        permissions: ['finance.read'],
      },
      {
        id: 'finance-reports-v2',
        label: 'گزارش‌ها و اسناد مالی',
        shortLabel: 'گزارش‌های مالی',
        href: '/finance/reports',
        icon: 'finance',
        description: 'سود و زیان، گردش، تأمین‌کنندگان و مستندات',
        roadmapStage: 37,
        permissions: ['finance.read'],
      },
      {
        id: 'finance-funds',
        label: 'صندوق‌ها و اهداف مالی',
        shortLabel: 'صندوق‌ها',
        href: '/finance/funds',
        icon: 'finance',
        description: 'هدف، ماندهٔ دارایی، ارزش روز و بایگانی صندوق',
        roadmapStage: 41,
        permissions: ['finance.read'],
      },
      {
        id: 'market-rates',
        label: 'نرخ بازار',
        shortLabel: 'نرخ بازار',
        href: '/finance/market-rates',
        icon: 'finance',
        description: 'نرخ‌های طلا، نقره، دلار و سکه و سابقهٔ ثبت',
        roadmapStage: 40,
        permissions: ['finance.read'],
      },
    ],
  },
  {
    id: 'customer-club',
    label: 'باشگاه مشتریان',
    icon: 'gift',
    items: [
      existing('customer-club'),
      existing('reward-policies'),
      existing('club-referrals'),
      existing('club-wallet'),
      existing('club-policy-history'),
      existing('club-operations'),
      existing('club-referral-risk'),
      existing('club-loyalty-report'),
      existing('club-reports'),
      existing('club-simulator'),
    ],
  },
  {
    id: 'marketing',
    label: 'بازاریابی و کمپین‌ها',
    icon: 'megaphone',
    items: [
      existing('campaigns'),
      existing('festivals'),
      existing('sales-campaigns'),
      existing('marketing-campaigns'),
      existing('campaign-links'),
      existing('growth'),
    ],
  },
  {
    id: 'content',
    label: 'محتوا',
    icon: 'content',
    items: [existing('content', { label: 'محتوای سایت' }), existing('knowledge')],
  },
  {
    id: 'settings',
    label: 'تنظیمات',
    icon: 'settings',
    items: [
      existing('settings', { label: 'تنظیمات عمومی' }),
      existing('payment-gateways', { label: 'تنظیمات درگاه و کارت‌به‌کارت' }),
      existing('finance-accounts'),
      existing('finance-opening'),
      existing('shipping-settings'),
      existing('plating-settings'),
      existing('order-notifications'),
      existing('notification-outbox'),
      existing('gift-finder'),
    ],
  },
  {
    id: 'management',
    label: 'مدیریت سامانه',
    icon: 'users',
    items: [existing('users'), existing('roles'), existing('audit'), existing('seo')],
  },
] satisfies readonly (AdminNavigationGroupDefinition & { icon: AdminNavigationIcon })[];

export function getAdminNavigation(
  user: AdminCurrentUser,
  sofEnabled = false,
): readonly AdminNavigationGroup[] {
  const groups: readonly AdminNavigationGroupDefinition[] = sofEnabled
    ? SOF_NAVIGATION
    : NAVIGATION_DEFINITIONS;
  return groups
    .map((group) => ({
      id: group.id,
      label: group.label,
      ...(group.icon ? { icon: group.icon } : {}),
      items: group.items
        .filter((item) => hasAllAdminPermissions(user, item.permissions))
        .filter((item) => !item.roles || item.roles.some((role) => user.roles.includes(role)))
        .map(toNavigationItem),
    }))
    .filter((group) => group.items.length > 0);
}

export function getAdminSection(section: string): AdminNavigationDefinition | undefined {
  return [...itemsById.values()].find((item) => item.href === `/${section}`);
}

export function findAdminNavigationItem(
  pathname: string,
  navigation: readonly AdminNavigationGroup[],
): AdminNavigationItem | undefined {
  let best: AdminNavigationItem | undefined;
  let length = 0;
  for (const { items } of navigation) {
    for (const item of items) {
      for (const path of [item.href, ...(item.relatedPaths ?? [])]) {
        if (path.length > length && isAdminNavigationItemActive(pathname, path)) {
          best = item;
          length = path.length;
        }
      }
    }
  }
  return best;
}

export function isAdminNavigationItemActive(pathname: string, href: string): boolean {
  return href === '/' ? pathname === '/' : pathname === href || pathname.startsWith(`${href}/`);
}
