#!/usr/bin/env python3
"""Fail closed before touching Docker; diagnostics never contain credential values."""

from __future__ import annotations

import hmac
import importlib.util
import os
import re
import sys
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlsplit

STAGING = '/etc/hamidian-silver/staging.env'
PRODUCTION = '/etc/hamidian-silver/production.env'
BOOTSTRAP = '/etc/hamidian-silver/staging-bootstrap.env'

spec = importlib.util.spec_from_file_location(
    'validate_production_env', Path(__file__).with_name('validate-production-env.py')
)
assert spec and spec.loader
shared = importlib.util.module_from_spec(spec)
spec.loader.exec_module(shared)

STAGING_FLAGS = frozenset({
    'CAMPAIGN_PROMOTIONS_ENABLED', 'CAMPAIGN_V2_CHECKOUT_ENABLED',
    'CATALOG_FACETS_ENABLED', 'PURCHASE_REWARD_WORKER_ENABLED', 'REFERRALS_ENABLED',
    'REFERRAL_GRANT_WORKER_ENABLED', 'REFERRAL_RISK_WORKER_ENABLED',
    'WALLET_CHECKOUT_ENABLED', 'WALLET_MAINTENANCE_ENABLED',
})
STAGING_ALLOWED_KEYS = shared.ALLOWED_KEYS | STAGING_FLAGS | {'REFERRAL_RISK_CONTEXT_SECRET'}


def validate(values: dict[str, str], production: dict[str, str] | None = None) -> list[str]:
    errors: list[str] = []
    for name in sorted(STAGING_FLAGS.union(shared.SOF_FLAGS)):
        if name in values and values[name] not in ('true', 'false'):
            errors.append(f'{name} must be true or false')
    for name in ('POSTGRES_PASSWORD', 'OTP_PEPPER'):
        if len(values.get(name, '')) < 32:
            errors.append(f'{name} must be at least 32 characters')
        if production and values.get(name) and production.get(name) and hmac.compare_digest(
            values[name], production[name]
        ):
            errors.append(f'{name} must differ from production')
    if values.get('POSTGRES_PASSWORD') and values.get('OTP_PEPPER') and hmac.compare_digest(
        values['POSTGRES_PASSWORD'], values['OTP_PEPPER']
    ):
        errors.append('Staging database password and OTP pepper must be independent')

    for name in ('POSTGRES_DB', 'POSTGRES_USER'):
        if values.get(name) != 'hamidian_staging':
            errors.append(f'{name} must be hamidian_staging')
    try:
        db = urlsplit(values.get('DATABASE_URL', ''))
        valid_db = (
            db.scheme == 'postgresql'
            and db.hostname == 'postgres'
            and db.port == 5432
            and unquote(db.username or '') == 'hamidian_staging'
            and unquote(db.password or '') == values.get('POSTGRES_PASSWORD')
            and db.path == '/hamidian_staging'
            and parse_qs(db.query) == {'schema': ['public']}
            and not db.fragment
        )
    except ValueError:
        valid_db = False
    if not valid_db:
        errors.append('DATABASE_URL must target only staging postgres:5432/hamidian_staging')

    fixed = {
        'MEDIA_PUBLIC_BASE_URL': 'https://media.staging.hamidian.shop/media',
        'CORS_ORIGINS': 'https://staging.hamidian.shop,https://admin.staging.hamidian.shop',
        'PAYMENT_CALLBACK_URL': 'https://staging.hamidian.shop/api/payment/callback',
        'ADMIN_APP_ORIGIN': 'https://admin.staging.hamidian.shop',
        'PAYMENT_PROVIDER': 'disabled',
        'IRANDARGAH_SANDBOX': 'true',
        'SHIPPING_PROVIDER': 'disabled',
        'STOCK_NOTIFICATIONS_ENABLED': 'false',
        'NEXT_PUBLIC_GA_MEASUREMENT_ID': '',
        'GOOGLE_SITE_VERIFICATION': '',
    }
    for name, expected in fixed.items():
        if values.get(name) != expected:
            errors.append(f'{name} must match staging-only configuration')
    for name in ('TELEGRAM_BOT_TOKEN', 'BALE_BOT_TOKEN'):
        if values.get(name) and len(values[name]) < 20:
            errors.append(f'{name} must contain a valid bot token or remain empty')
    telegram_relay_url = values.get('TELEGRAM_RELAY_URL', '')
    telegram_relay_secret = values.get('TELEGRAM_RELAY_SECRET', '')
    if bool(telegram_relay_url) != bool(telegram_relay_secret):
        errors.append('TELEGRAM_RELAY_URL and TELEGRAM_RELAY_SECRET must be configured together')
    if telegram_relay_url and not shared.is_safe_https_url(telegram_relay_url):
        errors.append('TELEGRAM_RELAY_URL must be a safe HTTPS URL')
    if telegram_relay_secret and len(telegram_relay_secret) < 32:
        errors.append('TELEGRAM_RELAY_SECRET must contain at least 32 characters')
    messaging_timeout = values.get('ADMIN_MESSAGING_REQUEST_TIMEOUT_MS', '')
    if not messaging_timeout.isdigit() or not 1000 <= int(messaging_timeout or '0') <= 60000:
        errors.append('ADMIN_MESSAGING_REQUEST_TIMEOUT_MS must be between 1000 and 60000')
    sms = values.get('SMS_PROVIDER')
    if sms not in ('disabled', 'kavenegar'):
        errors.append('SMS_PROVIDER must be disabled or kavenegar (never console)')
    if sms == 'kavenegar':
        if len(values.get('KAVENEGAR_API_KEY', '')) < 10 or not values.get(
            'KAVENEGAR_OTP_TEMPLATE'
        ):
            errors.append('Kavenegar test SMS requires API key and OTP template')
        for name in shared.KAVENEGAR_TRANSACTIONAL_TEMPLATE_KEYS:
            if not shared.KAVENEGAR_TEMPLATE_RE.fullmatch(values.get(name, '')):
                errors.append(f'{name} must be a configured Kavenegar template name')
    shipping = values.get('MANUAL_SHIPPING_COST_TOMAN', '')
    if not shipping.isascii() or not shipping.isdigit() or int(shipping or '0') > 2_147_483_647:
        errors.append('MANUAL_SHIPPING_COST_TOMAN must be unsigned and within range')
    token = values.get('IRANDARGAH_API_TOKEN', '')
    if token and not re.fullmatch(r'^idg_test_[A-Za-z0-9_-]{16,}$', token):
        errors.append('IRANDARGAH_API_TOKEN must be an idg_test_ token in staging')
    timeout = values.get('IRANDARGAH_REQUEST_TIMEOUT_MS', '')
    if not timeout.isdigit() or not 1000 <= int(timeout or '0') <= 60000:
        errors.append('IRANDARGAH_REQUEST_TIMEOUT_MS must be between 1000 and 60000')
    for name in ('MELLAT_TERMINAL_ID', 'MELLAT_USERNAME', 'MELLAT_PASSWORD'):
        if values.get(name):
            errors.append(f'{name} is forbidden in staging; use only IranDargah sandbox')
    return errors


def validate_bootstrap(contents: str) -> list[str]:
    required = {'OPERATIONAL_ADMIN_PHONE', 'OPERATIONAL_CONTACT_ADDRESS', 'OPERATIONAL_CONTACT_PHONES'}
    values: dict[str, str] = {}
    errors: list[str] = []
    for line in contents.splitlines():
        if not line.strip() or line.startswith('#'):
            continue
        if '=' not in line:
            errors.append('Bootstrap file has a malformed line')
            continue
        name, value = line.split('=', 1)
        if name not in required or name in values or value != value.strip() or any(
            c in value for c in ('$', '\\', '"', "'", '#', '\r', '\t')
        ):
            errors.append('Bootstrap file has an unknown, repeated or unsafe field')
        else:
            values[name] = value
    if not re.fullmatch(r'09[0-9]{9}', values.get('OPERATIONAL_ADMIN_PHONE', '')):
        errors.append('OPERATIONAL_ADMIN_PHONE must be a controlled Iranian test mobile')
    if len(values.get('OPERATIONAL_CONTACT_ADDRESS', '')) < 5:
        errors.append('OPERATIONAL_CONTACT_ADDRESS must be staging-only placeholder text')
    if not re.fullmatch(r'09[0-9]{9}(,09[0-9]{9})*', values.get('OPERATIONAL_CONTACT_PHONES', '')):
        errors.append('OPERATIONAL_CONTACT_PHONES must contain test phone numbers')
    return errors


def main() -> int:
    if os.geteuid() != 0 or sys.argv[1:] not in ([], ['--bootstrap']):
        print('Staging validation requires root; only --bootstrap is accepted', file=sys.stderr)
        return 1
    try:
        values, errors = shared.parse_env(
            shared.read_private_env(STAGING), allowed_keys=STAGING_ALLOWED_KEYS
        )
        if Path(PRODUCTION).exists() or Path(PRODUCTION).is_symlink():
            production, production_errors = shared.parse_env(shared.read_private_env(PRODUCTION))
            if production_errors:
                raise ValueError('Production env could not be safely compared')
        else:
            production = None
        errors.extend(validate(values, production))
        if sys.argv[1:] == ['--bootstrap']:
            errors.extend(validate_bootstrap(shared.read_private_env(BOOTSTRAP)))
    except (OSError, UnicodeError, ValueError) as error:
        print(f'Staging env is missing, unreadable or unsafe: {type(error).__name__}', file=sys.stderr)
        return 1
    if errors:
        for error in errors:
            print(f'Staging env: {error}', file=sys.stderr)
        return 1
    print('Staging env and production separation: OK')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
