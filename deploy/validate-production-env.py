#!/usr/bin/env python3
"""Validate the root-owned Compose env file without ever printing secret values.

Run on the VPS: sudo python3 deploy/validate-production-env.py
This deliberately accepts only the simple KEY=VALUE subset used by our template.
"""

import hmac
import os
import re
import stat
import sys
from urllib.parse import parse_qs, unquote, urlsplit


ENV_PATH = "/etc/hamidian-silver/production.env"
SOF_FLAGS = (
    "HAMIDIAN_SOF_ADMIN_NAVIGATION",
    "HAMIDIAN_SOF_DEDICATED_STOCK",
    "HAMIDIAN_SOF_MARKET_RATE_POLLING",
)
ALLOWED_KEYS = frozenset(
    {
        "POSTGRES_DB", "POSTGRES_USER", "POSTGRES_PASSWORD", "DATABASE_URL", "OTP_PEPPER",
        "NPM_REGISTRY", "PRISMA_ENGINES_MIRROR",
        "MEDIA_PUBLIC_BASE_URL", "CORS_ORIGINS", "PAYMENT_CALLBACK_URL",
        "SMS_PROVIDER", "KAVENEGAR_API_KEY", "KAVENEGAR_OTP_TEMPLATE", "KAVENEGAR_SENDER",
        "KAVENEGAR_PAYMENT_VERIFIED_TEMPLATE", "KAVENEGAR_PAYMENT_RECEIPT_SUBMITTED_TEMPLATE",
        "KAVENEGAR_PAYMENT_RECEIPT_REJECTED_TEMPLATE", "KAVENEGAR_SHIPMENT_TRACKING_TEMPLATE",
        "KAVENEGAR_ORDER_PROCESSING_TEMPLATE",
        "KAVENEGAR_ORDER_SHIPPED_TEMPLATE", "KAVENEGAR_ORDER_DELIVERED_TEMPLATE",
        "KAVENEGAR_ORDER_CANCELLED_TEMPLATE",
        "STOCK_NOTIFICATIONS_ENABLED",
        "KAVENEGAR_STOCK_AVAILABLE_TEMPLATE",
        "WALLET_ACTIVATION_SMS_ENABLED", "WALLET_EXPIRY_SMS_ENABLED",
        "KAVENEGAR_WALLET_ACTIVATION_TEMPLATE", "KAVENEGAR_WALLET_EXPIRY_TEMPLATE",
        "ADMIN_APP_ORIGIN", "TELEGRAM_BOT_TOKEN", "TELEGRAM_RELAY_URL",
        "TELEGRAM_RELAY_SECRET", "BALE_BOT_TOKEN",
        "ADMIN_MESSAGING_REQUEST_TIMEOUT_MS",
        "PAYMENT_PROVIDER", "IRANDARGAH_API_TOKEN", "IRANDARGAH_SANDBOX",
        "IRANDARGAH_REQUEST_TIMEOUT_MS", "MELLAT_TERMINAL_ID", "MELLAT_USERNAME", "MELLAT_PASSWORD",
        "SHIPPING_PROVIDER", "MANUAL_SHIPPING_COST_TOMAN",
        "NEXT_PUBLIC_GA_MEASUREMENT_ID", "GOOGLE_SITE_VERIFICATION",
        *SOF_FLAGS,
    }
)
NAME_RE = re.compile(r"^[A-Z][A-Z0-9_]*$")
DB_NAME_RE = re.compile(r"^[a-zA-Z_][a-zA-Z0-9_]*$")
IRANDARGAH_LIVE_TOKEN_RE = re.compile(r"^idg_live_[A-Za-z0-9_-]{16,}$")
KAVENEGAR_TEMPLATE_RE = re.compile(r"^[A-Za-z0-9-]+$")
GA_MEASUREMENT_ID_RE = re.compile(r"^G-[A-Z0-9]+$")
GOOGLE_SITE_VERIFICATION_RE = re.compile(r"^[A-Za-z0-9._=-]{6,512}$")
KAVENEGAR_TRANSACTIONAL_TEMPLATE_KEYS = (
    "KAVENEGAR_PAYMENT_VERIFIED_TEMPLATE",
    "KAVENEGAR_PAYMENT_RECEIPT_SUBMITTED_TEMPLATE",
    "KAVENEGAR_PAYMENT_RECEIPT_REJECTED_TEMPLATE",
    "KAVENEGAR_SHIPMENT_TRACKING_TEMPLATE",
    "KAVENEGAR_ORDER_PROCESSING_TEMPLATE",
    "KAVENEGAR_ORDER_SHIPPED_TEMPLATE",
    "KAVENEGAR_ORDER_DELIVERED_TEMPLATE",
    "KAVENEGAR_ORDER_CANCELLED_TEMPLATE",
)


def parse_env(contents: str, *, allowed_keys: frozenset[str] = ALLOWED_KEYS) -> tuple[dict[str, str], list[str]]:
    values: dict[str, str] = {}
    errors: list[str] = []
    for number, line in enumerate(contents.splitlines(), 1):
        if not line.strip() or line.startswith("#"):
            continue
        if "=" not in line:
            errors.append(f"Line {number}: expected KEY=VALUE")
            continue
        name, value = line.split("=", 1)
        if not NAME_RE.fullmatch(name) or name not in allowed_keys:
            errors.append(f"Line {number}: unknown or malformed key")
        elif name in values:
            errors.append(f"Line {number}: duplicate key {name}")
        elif (
            value != value.strip()
            or value.startswith(("'", '"'))
            or not value.isascii()
            or any(character in value for character in ("$", "\\", "\r", "\t"))
        ):
            errors.append(f"Line {number}: {name} must be an unquoted literal without interpolation")
        else:
            values[name] = value
    return values, errors


def is_safe_https_url(value: str) -> bool:
    try:
        url = urlsplit(value)
        return bool(
            url.scheme == "https"
            and url.hostname
            and not url.username
            and not url.password
            and not url.query
            and not url.fragment
        )
    except ValueError:
        return False


def validate(values: dict[str, str]) -> list[str]:
    errors: list[str] = []
    for key in SOF_FLAGS:
        if key in values and values[key] not in ("true", "false"):
            errors.append(f"{key} must be true or false")
    for key in ("POSTGRES_DB", "POSTGRES_USER", "POSTGRES_PASSWORD", "DATABASE_URL", "OTP_PEPPER"):
        if not values.get(key):
            errors.append(f"{key} is required")

    for key in ("POSTGRES_DB", "POSTGRES_USER"):
        if values.get(key) and not DB_NAME_RE.fullmatch(values[key]):
            errors.append(f"{key} must be a simple database identifier")

    for key in ("POSTGRES_PASSWORD", "OTP_PEPPER"):
        if key in values and len(values[key]) < 32:
            errors.append(f"{key} must have at least 32 characters")
    if values.get("POSTGRES_PASSWORD") and values.get("OTP_PEPPER") and hmac.compare_digest(
        values["POSTGRES_PASSWORD"], values["OTP_PEPPER"]
    ):
        errors.append("OTP_PEPPER must be independent from POSTGRES_PASSWORD")

    if values.get("DATABASE_URL"):
        try:
            url = urlsplit(values["DATABASE_URL"])
            valid = (
                url.scheme == "postgresql"
                and url.hostname == "postgres"
                and url.port == 5432
                and unquote(url.username or "") == values.get("POSTGRES_USER")
                and unquote(url.password or "") == values.get("POSTGRES_PASSWORD")
                and url.path == "/" + values.get("POSTGRES_DB", "")
                and parse_qs(url.query) == {"schema": ["public"]}
                and not url.fragment
            )
        except ValueError:
            valid = False
        if not valid:
            errors.append("DATABASE_URL must use matching credentials and postgres:5432/... ?schema=public")

    if values.get("NPM_REGISTRY") not in {
        "https://registry.npmjs.org",
        "https://registry.npmmirror.com",
    }:
        errors.append("NPM_REGISTRY must use an approved HTTPS package registry")

    if values.get("PRISMA_ENGINES_MIRROR") not in {
        "https://binaries.prisma.sh",
        "https://registry.npmmirror.com/-/binary/prisma",
    }:
        errors.append("PRISMA_ENGINES_MIRROR must use an approved HTTPS engine mirror")

    fixed = {
        "MEDIA_PUBLIC_BASE_URL": "https://media.hamidian.shop/media",
        "CORS_ORIGINS": "https://hamidian.shop,https://admin.hamidian.shop",
        "PAYMENT_CALLBACK_URL": "https://hamidian.shop/api/payment/callback",
        "ADMIN_APP_ORIGIN": "https://admin.hamidian.shop",
    }
    for key, expected in fixed.items():
        if values.get(key) != expected:
            errors.append(f"{key} must match the production domain configuration")

    for key in ("TELEGRAM_BOT_TOKEN", "BALE_BOT_TOKEN"):
        if values.get(key) and len(values[key]) < 20:
            errors.append(f"{key} must contain a valid bot token or remain empty")
    telegram_relay_url = values.get("TELEGRAM_RELAY_URL", "")
    telegram_relay_secret = values.get("TELEGRAM_RELAY_SECRET", "")
    if bool(telegram_relay_url) != bool(telegram_relay_secret):
        errors.append("TELEGRAM_RELAY_URL and TELEGRAM_RELAY_SECRET must be configured together")
    if telegram_relay_url and not is_safe_https_url(telegram_relay_url):
        errors.append("TELEGRAM_RELAY_URL must be a safe HTTPS URL")
    if telegram_relay_secret and len(telegram_relay_secret) < 32:
        errors.append("TELEGRAM_RELAY_SECRET must contain at least 32 characters")
    messaging_timeout = values.get("ADMIN_MESSAGING_REQUEST_TIMEOUT_MS", "")
    if not messaging_timeout.isdigit() or not 1000 <= int(messaging_timeout or "0") <= 60000:
        errors.append("ADMIN_MESSAGING_REQUEST_TIMEOUT_MS must be between 1000 and 60000")

    ga_measurement_id = values.get("NEXT_PUBLIC_GA_MEASUREMENT_ID", "")
    if ga_measurement_id and not GA_MEASUREMENT_ID_RE.fullmatch(ga_measurement_id.upper()):
        errors.append("NEXT_PUBLIC_GA_MEASUREMENT_ID must be a GA4 G-... measurement ID or remain empty")

    google_verification = values.get("GOOGLE_SITE_VERIFICATION", "")
    if google_verification and not GOOGLE_SITE_VERIFICATION_RE.fullmatch(google_verification):
        errors.append("GOOGLE_SITE_VERIFICATION contains unsupported characters")

    if values.get("SHIPPING_PROVIDER") != "disabled":
        errors.append("SHIPPING_PROVIDER must be disabled while Postex is off")
    shipping_cost = values.get("MANUAL_SHIPPING_COST_TOMAN", "")
    if not shipping_cost.isascii() or not shipping_cost.isdigit() or int(shipping_cost or "0") > 2_147_483_647:
        errors.append("MANUAL_SHIPPING_COST_TOMAN must be an unsigned amount in toman")

    sms = values.get("SMS_PROVIDER")
    if sms not in ("disabled", "kavenegar"):
        errors.append("SMS_PROVIDER must be disabled or kavenegar (never console in production)")
    if sms == "kavenegar":
        if len(values.get("KAVENEGAR_API_KEY", "")) < 10 or not values.get(
            "KAVENEGAR_OTP_TEMPLATE"
        ):
            errors.append("KAVENEGAR_API_KEY and KAVENEGAR_OTP_TEMPLATE are required for kavenegar")
        for key in KAVENEGAR_TRANSACTIONAL_TEMPLATE_KEYS:
            if not KAVENEGAR_TEMPLATE_RE.fullmatch(values.get(key, "")):
                errors.append(f"{key} must be a configured Kavenegar template name")

    stock_notifications_enabled = values.get("STOCK_NOTIFICATIONS_ENABLED", "false")
    if stock_notifications_enabled not in ("true", "false"):
        errors.append("STOCK_NOTIFICATIONS_ENABLED must be true or false")
    stock_template = values.get("KAVENEGAR_STOCK_AVAILABLE_TEMPLATE", "")
    if stock_template and not KAVENEGAR_TEMPLATE_RE.fullmatch(stock_template):
        errors.append("KAVENEGAR_STOCK_AVAILABLE_TEMPLATE must be a valid template name or remain empty")
    if stock_notifications_enabled == "true":
        if sms != "kavenegar":
            errors.append("STOCK_NOTIFICATIONS_ENABLED requires SMS_PROVIDER=kavenegar")
        if not stock_template:
            errors.append(
                "KAVENEGAR_STOCK_AVAILABLE_TEMPLATE is required when stock notifications are enabled"
            )

    for key in ("WALLET_ACTIVATION_SMS_ENABLED", "WALLET_EXPIRY_SMS_ENABLED"):
        if key in values and values[key] not in ("true", "false"):
            errors.append(f"{key} must be true or false")
    for key in ("KAVENEGAR_WALLET_ACTIVATION_TEMPLATE", "KAVENEGAR_WALLET_EXPIRY_TEMPLATE"):
        template = values.get(key, "")
        if template and not KAVENEGAR_TEMPLATE_RE.fullmatch(template):
            errors.append(f"{key} must be a valid template name or remain empty")
    if values.get("WALLET_EXPIRY_SMS_ENABLED") == "true":
        if sms != "kavenegar":
            errors.append("WALLET_EXPIRY_SMS_ENABLED requires SMS_PROVIDER=kavenegar")
        if not values.get("KAVENEGAR_WALLET_EXPIRY_TEMPLATE"):
            errors.append("KAVENEGAR_WALLET_EXPIRY_TEMPLATE is required when expiry SMS is enabled")

    # PAYMENT_PROVIDER is a legacy flag; availability is set in Admin/DB.
    if values.get("PAYMENT_PROVIDER") != "disabled":
        errors.append("PAYMENT_PROVIDER must remain disabled; enable one gateway through Admin/DB")
    if values.get("IRANDARGAH_SANDBOX") != "false":
        errors.append("IRANDARGAH_SANDBOX must be false in production")
    if not IRANDARGAH_LIVE_TOKEN_RE.fullmatch(values.get("IRANDARGAH_API_TOKEN", "")):
        errors.append("IRANDARGAH_API_TOKEN must be a live idg_live_ token")
    timeout = values.get("IRANDARGAH_REQUEST_TIMEOUT_MS", "")
    if not timeout.isdigit() or not 1000 <= int(timeout or "0") <= 60000:
        errors.append("IRANDARGAH_REQUEST_TIMEOUT_MS must be between 1000 and 60000")
    mellat = tuple(
        values.get(key, "")
        for key in ("MELLAT_TERMINAL_ID", "MELLAT_USERNAME", "MELLAT_PASSWORD")
    )
    if any(mellat) and (not all(mellat) or not mellat[0].isdigit()):
        errors.append("MELLAT_TERMINAL_ID, MELLAT_USERNAME, MELLAT_PASSWORD must be complete")
    configured = sum(bool(part) for part in (values.get("IRANDARGAH_API_TOKEN"), mellat[0]))
    if configured > 1:
        errors.append("Configure credentials for only one payment gateway initially")
    return errors


def read_private_env(path: str) -> str:
    directory = os.stat(os.path.dirname(os.path.abspath(path)), follow_symlinks=False)
    if not stat.S_ISDIR(directory.st_mode) or directory.st_uid != 0 or stat.S_IMODE(directory.st_mode) != 0o700:
        raise ValueError("Env directory must be root-owned with mode 0700")
    # O_NOFOLLOW rejects symlinks; fstat verifies the opened inode, avoiding a TOCTOU check.
    descriptor = os.open(path, os.O_RDONLY | os.O_NOFOLLOW)
    try:
        metadata = os.fstat(descriptor)
        if not stat.S_ISREG(metadata.st_mode) or metadata.st_uid != 0 or stat.S_IMODE(metadata.st_mode) != 0o600:
            raise ValueError("Env file must be a regular, root-owned file with mode 0600")
        if metadata.st_size > 64 * 1024:
            raise ValueError("Env file is unexpectedly large")
        return os.read(descriptor, 64 * 1024 + 1).decode("utf-8")
    finally:
        os.close(descriptor)


if __name__ == "__main__":
    try:
        raw = read_private_env(sys.argv[1] if len(sys.argv) == 2 else ENV_PATH)
        env, parse_errors = parse_env(raw)
        problems = parse_errors + validate(env)
    except (OSError, ValueError, UnicodeError) as error:
        # Never include file contents, exception repr or a connection URL in stderr.
        print(f"Production env check failed: {type(error).__name__}", file=sys.stderr)
        sys.exit(1)
    for problem in problems:
        print(f"Production env check failed: {problem}", file=sys.stderr)
    if problems:
        sys.exit(1)
    print("Production env structure and permissions: OK (service health not checked)")
