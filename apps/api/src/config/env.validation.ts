import * as Joi from 'joi';
import { isAbsolute } from 'node:path';

const absoluteProductionPath = Joi.string()
  .min(1)
  .empty('')
  .custom((value: string, helpers) =>
    isAbsolute(value) ? value : helpers.error('string.absolutePath'),
  )
  .messages({
    'string.absolutePath': '{{#label}} must be an absolute filesystem path in production',
  });

const kavenegarTemplate = Joi.when('SMS_PROVIDER', {
  is: 'kavenegar',
  // oxlint-disable-next-line unicorn/no-thenable -- `then` is Joi conditional syntax.
  then: Joi.string()
    .pattern(/^[A-Za-z0-9-]+$/)
    .required(),
  otherwise: Joi.string().allow('').optional(),
});

const optionalKavenegarTemplate = Joi.string()
  .pattern(/^[A-Za-z0-9-]+$/)
  .allow('')
  .optional();

export const envValidationSchema = Joi.object({
  NODE_ENV: Joi.string().valid('development', 'test', 'production').default('development'),
  PURCHASE_REWARD_WORKER_ENABLED: Joi.boolean().default(false),
  CAMPAIGN_PROMOTIONS_ENABLED: Joi.boolean().default(true),
  CAMPAIGN_V2_CHECKOUT_ENABLED: Joi.boolean().default(false),
  WALLET_CHECKOUT_ENABLED: Joi.boolean().default(true),
  WALLET_ACTIVATION_SMS_ENABLED: Joi.boolean().default(true),
  WALLET_EXPIRY_SMS_ENABLED: Joi.boolean().default(false),
  WALLET_MAINTENANCE_ENABLED: Joi.boolean().default(false),
  REFERRALS_ENABLED: Joi.boolean().default(false),
  REFERRAL_RISK_WORKER_ENABLED: Joi.boolean().default(false),
  REFERRAL_GRANT_WORKER_ENABLED: Joi.boolean().default(false),
  REFERRAL_RISK_CONTEXT_SECRET: Joi.string().min(32).empty('').optional(),
  REFERRAL_ATTRIBUTION_DAYS: Joi.number().integer().min(1).max(365).default(30),
  REFERRAL_REQUIRE_VERIFIED_PHONE: Joi.boolean().default(true),
  REFERRAL_MAX_ACCOUNT_AGE_DAYS: Joi.number().integer().min(0).max(3650).default(0),
  HOST: Joi.string().default('0.0.0.0'),
  PORT: Joi.number().port().default(3000),
  HTTP_REQUEST_TIMEOUT_MS: Joi.number().integer().min(1000).max(120000).default(30000),
  HTTP_HEADERS_TIMEOUT_MS: Joi.number().integer().min(1000).max(120000).default(15000),
  HTTP_KEEP_ALIVE_TIMEOUT_MS: Joi.number().integer().min(1000).max(30000).default(5000),
  HTTP_MAX_REQUESTS_PER_SOCKET: Joi.number().integer().min(1).max(10000).default(1000),
  CORS_ORIGINS: Joi.string().min(1).default('http://localhost:3001,http://localhost:3002'),
  MEDIA_STORAGE_ROOT: Joi.when('NODE_ENV', {
    is: 'production',
    // oxlint-disable-next-line unicorn/no-thenable -- `then` is Joi conditional syntax.
    then: absoluteProductionPath.required(),
    otherwise: Joi.string().min(1).empty('').default('.data/media'),
  }),
  MEDIA_PUBLIC_BASE_URL: Joi.when('NODE_ENV', {
    is: 'production',
    // oxlint-disable-next-line unicorn/no-thenable -- `then` is Joi conditional syntax.
    then: Joi.string()
      .uri({ scheme: ['http', 'https'] })
      .empty('')
      .required(),
    otherwise: Joi.string()
      .uri({ scheme: ['http', 'https'] })
      .empty('')
      .default('http://localhost:3000/media'),
  }),
  DATABASE_URL: Joi.string()
    .uri({ scheme: ['postgresql', 'postgres'] })
    .required(),
  OTP_PEPPER: Joi.string().min(32).required(),
  AUTH_SESSION_TTL_DAYS: Joi.number().integer().min(1).max(90).default(30),
  SMS_PROVIDER: Joi.when('NODE_ENV', {
    is: 'production',
    // oxlint-disable-next-line unicorn/no-thenable -- `then` is Joi conditional syntax.
    then: Joi.string().valid('disabled', 'kavenegar').default('disabled'),
    otherwise: Joi.string().valid('disabled', 'console', 'kavenegar').default('disabled'),
  }),
  KAVENEGAR_API_KEY: Joi.when('SMS_PROVIDER', {
    is: 'kavenegar',
    // oxlint-disable-next-line unicorn/no-thenable -- `then` is Joi conditional syntax.
    then: Joi.string().min(10).required(),
    otherwise: Joi.string().allow('').optional(),
  }),
  KAVENEGAR_OTP_TEMPLATE: Joi.when('SMS_PROVIDER', {
    is: 'kavenegar',
    // oxlint-disable-next-line unicorn/no-thenable -- `then` is Joi conditional syntax.
    then: Joi.string().min(1).required(),
    otherwise: Joi.string().allow('').optional(),
  }),
  KAVENEGAR_PAYMENT_VERIFIED_TEMPLATE: kavenegarTemplate,
  KAVENEGAR_PAYMENT_RECEIPT_SUBMITTED_TEMPLATE: kavenegarTemplate,
  KAVENEGAR_PAYMENT_RECEIPT_REJECTED_TEMPLATE: kavenegarTemplate,
  KAVENEGAR_SHIPMENT_TRACKING_TEMPLATE: kavenegarTemplate,
  KAVENEGAR_ORDER_PROCESSING_TEMPLATE: kavenegarTemplate,
  KAVENEGAR_ORDER_SHIPPED_TEMPLATE: kavenegarTemplate,
  KAVENEGAR_ORDER_DELIVERED_TEMPLATE: kavenegarTemplate,
  KAVENEGAR_ORDER_CANCELLED_TEMPLATE: kavenegarTemplate,
  KAVENEGAR_WALLET_ACTIVATION_TEMPLATE: optionalKavenegarTemplate,
  KAVENEGAR_WALLET_EXPIRY_TEMPLATE: optionalKavenegarTemplate,
  STOCK_NOTIFICATIONS_ENABLED: Joi.when('SMS_PROVIDER', {
    is: 'kavenegar',
    // oxlint-disable-next-line unicorn/no-thenable -- `then` is Joi conditional syntax.
    then: Joi.boolean().truthy('true').falsy('false').default(false),
    otherwise: Joi.boolean().truthy('true').falsy('false').valid(false).default(false),
  }),
  KAVENEGAR_STOCK_AVAILABLE_TEMPLATE: Joi.when('STOCK_NOTIFICATIONS_ENABLED', {
    is: true,
    // oxlint-disable-next-line unicorn/no-thenable -- `then` is Joi conditional syntax.
    then: Joi.string()
      .pattern(/^[A-Za-z0-9-]+$/)
      .required(),
    otherwise: optionalKavenegarTemplate,
  }),
  ADMIN_APP_ORIGIN: Joi.string()
    .uri({ scheme: ['http', 'https'] })
    .default('http://localhost:3002'),
  STOREFRONT_PUBLIC_ORIGIN: Joi.string()
    .uri({ scheme: ['http', 'https'] })
    .empty('')
    .optional(),
  SEO_ISSUES_ENABLED: Joi.boolean().default(false),
  SEO_ISSUES_TELEGRAM_ENABLED: Joi.boolean().default(false),
  SEO_ISSUES_COMPARISON_DAYS: Joi.number().valid(7, 14).default(7),
  SEO_ISSUES_MIN_IMPRESSIONS: Joi.number().integer().min(100).max(10000).default(400),
  SEO_ISSUES_MIN_CLICKS: Joi.number().integer().min(10).max(1000).default(30),
  SEO_ISSUES_DROP_PERCENT: Joi.number().integer().min(25).max(85).default(40),
  SEO_INSPECTION_ENABLED: Joi.boolean().default(false),
  SEO_INSPECTION_ORIGIN: Joi.string()
    .uri({ scheme: ['https'] })
    .empty('')
    .optional(),
  SEO_INSPECTION_DAILY_LIMIT: Joi.number().integer().min(1).max(100).default(30),
  SEO_AUDIT_ENABLED: Joi.boolean().default(false),
  SEARCH_CONSOLE_SYNC_ENABLED: Joi.boolean().default(false),
  SEARCH_CONSOLE_SYNC_HISTORY_DAYS: Joi.number().integer().min(3).max(90).default(30),
  SEARCH_CONSOLE_SYNC_SEARCH_TYPES: Joi.string()
    .pattern(/^(web|image|video|news)(,(web|image|video|news)){0,3}$/)
    .default('web'),
  ATTRIBUTION_MODEL: Joi.string().valid('FIRST_NON_DIRECT', 'LAST_NON_DIRECT').optional(),
  ATTRIBUTION_WINDOW_DAYS: Joi.number().integer().min(1).max(90).optional(),
  TELEGRAM_BOT_TOKEN: Joi.string().min(20).allow('').optional(),
  TELEGRAM_RELAY_URL: Joi.string()
    .uri({ scheme: ['https'] })
    .allow('')
    .optional(),
  TELEGRAM_RELAY_SECRET: Joi.string().min(32).allow('').optional(),
  ADMIN_DAILY_PURCHASE_TELEGRAM_CHAT_ID: Joi.string()
    .pattern(/^-100[0-9]{6,25}$/)
    .empty('')
    .optional(),
  BALE_BOT_TOKEN: Joi.string().min(20).allow('').optional(),
  ADMIN_MESSAGING_REQUEST_TIMEOUT_MS: Joi.number().integer().min(1000).max(60000).default(8000),
  ADMIN_MESSAGING_OUTBOX_BATCH_SIZE: Joi.number().integer().min(1).max(200).default(50),
  ADMIN_MESSAGING_OUTBOX_STALE_MINUTES: Joi.number().integer().min(1).max(1440).default(10),
  PAYMENT_PROVIDER: Joi.string().valid('disabled', 'irandargah').default('disabled'),
  PAYMENT_CALLBACK_URL: Joi.string()
    .uri({ scheme: ['http', 'https'] })
    .default('http://localhost:3000/api/v1/payments/callback'),
  ZARINPAL_MERCHANT_ID: Joi.string().guid().allow('').optional(),
  ZARINPAL_SANDBOX: Joi.boolean().truthy('true').falsy('false').default(true),
  ZIBAL_MERCHANT_ID: Joi.string().min(1).allow('').optional(),
  IRANDARGAH_API_TOKEN: Joi.string()
    .pattern(/^idg_(?:live|test)_[A-Za-z0-9_-]{16,}$/)
    .allow('')
    .optional(),
  IRANDARGAH_SANDBOX: Joi.boolean().truthy('true').falsy('false').default(true),
  IRANDARGAH_REQUEST_TIMEOUT_MS: Joi.number().integer().min(1000).max(60000).default(8000),
  MELLAT_TERMINAL_ID: Joi.string().pattern(/^\d+$/).allow('').optional(),
  MELLAT_USERNAME: Joi.string().min(1).allow('').optional(),
  MELLAT_PASSWORD: Joi.string().min(1).allow('').optional(),
  MELLAT_SOAP_URL: Joi.string()
    .uri({ scheme: ['https'] })
    .default('https://bpm.shaparak.ir/pgwchannel/services/pgw'),
  MELLAT_START_PAY_URL: Joi.string()
    .uri({ scheme: ['https'] })
    .default('https://bpm.shaparak.ir/pgwchannel/startpay.mellat'),
  MELLAT_REQUEST_TIMEOUT_MS: Joi.number().integer().min(1000).max(60000).default(10000),
  SHIPPING_PROVIDER: Joi.string().valid('disabled', 'postex').default('disabled'),
  MANUAL_SHIPPING_COST_TOMAN: Joi.number().integer().min(0).max(2_147_483_647).default(0),
  POSTEX_API_BASE_URL: Joi.string()
    .uri({ scheme: ['https'] })
    .default('https://api.postex.ir/api/v1'),
  POSTEX_TRACKING_BASE_URL: Joi.string()
    .uri({ scheme: ['https'] })
    .default('https://api.postex.ir/api/app/v1'),
  POSTEX_API_KEY: Joi.when('SHIPPING_PROVIDER', {
    is: 'postex',
    // oxlint-disable-next-line unicorn/no-thenable -- `then` is Joi conditional syntax.
    then: Joi.string().min(10).required(),
    otherwise: Joi.string().allow('').optional(),
  }),
  POSTEX_ORIGIN_CITY_CODE: Joi.when('SHIPPING_PROVIDER', {
    is: 'postex',
    // oxlint-disable-next-line unicorn/no-thenable -- `then` is Joi conditional syntax.
    then: Joi.number().integer().positive().required(),
    otherwise: Joi.number().integer().positive().optional(),
  }),
  POSTEX_ORIGIN_CITY_NAME: Joi.when('SHIPPING_PROVIDER', {
    is: 'postex',
    // oxlint-disable-next-line unicorn/no-thenable -- `then` is Joi conditional syntax.
    then: Joi.string().min(1).required(),
    otherwise: Joi.string().allow('').optional(),
  }),
  POSTEX_ORIGIN_POSTAL_CODE: Joi.when('SHIPPING_PROVIDER', {
    is: 'postex',
    // oxlint-disable-next-line unicorn/no-thenable -- `then` is Joi conditional syntax.
    then: Joi.string()
      .pattern(/^\d{10}$/)
      .required(),
    otherwise: Joi.string().allow('').optional(),
  }),
  POSTEX_ORIGIN_ADDRESS: Joi.when('SHIPPING_PROVIDER', {
    is: 'postex',
    // oxlint-disable-next-line unicorn/no-thenable -- `then` is Joi conditional syntax.
    then: Joi.string().min(5).required(),
    otherwise: Joi.string().allow('').optional(),
  }),
  POSTEX_ORIGIN_FIRST_NAME: Joi.when('SHIPPING_PROVIDER', {
    is: 'postex',
    // oxlint-disable-next-line unicorn/no-thenable -- `then` is Joi conditional syntax.
    then: Joi.string().min(1).required(),
    otherwise: Joi.string().allow('').optional(),
  }),
  POSTEX_ORIGIN_LAST_NAME: Joi.when('SHIPPING_PROVIDER', {
    is: 'postex',
    // oxlint-disable-next-line unicorn/no-thenable -- `then` is Joi conditional syntax.
    then: Joi.string().min(1).required(),
    otherwise: Joi.string().allow('').optional(),
  }),
  POSTEX_ORIGIN_MOBILE: Joi.when('SHIPPING_PROVIDER', {
    is: 'postex',
    // oxlint-disable-next-line unicorn/no-thenable -- `then` is Joi conditional syntax.
    then: Joi.string()
      .pattern(/^(?:\+98|98|0)?9\d{9}$/)
      .required(),
    otherwise: Joi.string().allow('').optional(),
  }),
  POSTEX_ORIGIN_PHONE: Joi.string().allow('').optional(),
  POSTEX_ORIGIN_COMPANY_NAME: Joi.string().allow('').optional(),
  POSTEX_BOX_TYPE_ID: Joi.when('SHIPPING_PROVIDER', {
    is: 'postex',
    // oxlint-disable-next-line unicorn/no-thenable -- `then` is Joi conditional syntax.
    then: Joi.number().integer().positive().required(),
    otherwise: Joi.number().integer().positive().optional(),
  }),
  POSTEX_COLLECTION_TYPE: Joi.when('SHIPPING_PROVIDER', {
    is: 'postex',
    // oxlint-disable-next-line unicorn/no-thenable -- `then` is Joi conditional syntax.
    then: Joi.string().min(1).required(),
    otherwise: Joi.string().allow('').optional(),
  }),
  POSTEX_PAYMENT_TYPE: Joi.string().valid('SENDER', 'RECEIVER').default('SENDER'),
  POSTEX_REQUEST_TIMEOUT_MS: Joi.number().integer().min(1000).max(60000).default(15000),
});
