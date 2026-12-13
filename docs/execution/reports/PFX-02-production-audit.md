# PFX-02 — جمع‌آوری شواهد خواندنی رخداد پرداخت

تاریخ بررسی ۲۲ آذر ۱۴۰۵ به وقت تهران است. دستورات این گزارش برای اپراتور مجاز Production آماده شده‌اند. خروجی واقعی سرور هنوز دریافت نشده است.

## ۱. از پنل ایران‌درگاه

برای هر چهار ردیف رخداد، جزئیات تراکنش را باز کنید و در فایل خصوصی اپراتور، شناسهٔ ردیف پنل، `authority`، `order_id`، مبلغ ریال، وضعیت، زمان ایجاد و تأیید و وضعیت استرداد را بردارید. شمارهٔ عددی ردیف پنل ممکن است `authority` نباشد. برای مورد موفق، کد پیگیری گزارش‌شده را با مرجع درگاه تطبیق دهید و بررسی کنید `callback_url` به کدام شناسهٔ تلاش ثبت‌شده در مسیر `/api/payment/callback/…` اشاره می‌کند. فقط اجزای لازم را نگه دارید. دادهٔ کارت، موبایل، IP، توکن یا بدنهٔ خام لازم نیست. [مستندات فهرست و جزئیات تراکنش ایران‌درگاه](https://docs.irandargah.com/#transaction-detail)

## ۲. نسخه و وضعیت رکوردهای فروشگاه

در ریشهٔ مخزن روی مک اجرا کنید.

```bash
scp docs/execution/reports/PFX-production-audit.sql hamidian-srv01:./pfx-production-audit.sql
ssh hamidian-srv01
```

در نشست SSH اجرا کنید. شناسه‌های واقعی را در سه ورودی جدا وارد کنید. جداکننده ویرگول انگلیسی بدون فاصله است. اگر مقداری را هنوز ندارید، برای آن ورودی Enter بزنید.

```bash
sudo -v
project=/opt/hamidian-silver/current
dc=(sudo -n docker compose --project-name hamidian-silver-production
  --project-directory "$project"
  --env-file /etc/hamidian-silver/production.env
  -f "$project/compose.production.yaml")
sudo -n readlink -f "$project"
sudo -n cat "$project/.hamidian-release-sha"
"${dc[@]}" ps --format 'table {{.Service}}\t{{.Image}}\t{{.Status}}' api storefront admin postgres
read -r -p 'Gateway authorities: ' pfx_authorities
read -r -p 'Bank/provider references: ' pfx_references
read -r -p 'Gateway merchant order numbers: ' pfx_orders
"${dc[@]}" exec -T -e PGOPTIONS='-c default_transaction_read_only=on' postgres sh -c '
  exec psql -X -w -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v ON_ERROR_STOP=1 "$@"
' sh -v "authorities=$pfx_authorities" -v "references=$pfx_references" \
  -v "gateway_orders=$pfx_orders" < "$HOME/pfx-production-audit.sql"
```

بخش A نوع تطبیق مستقیم را نشان می‌دهد. در B، سفارش‌هایی با زمان و مبلغ نزدیک برای بررسی اپراتور نمایش داده می‌شوند. تطبیق مبلغ و زمان به‌تنهایی مجوز نسبت‌دادن پرداخت نیست. C وضعیت و زمان تلاش‌ها و دلیل طبقه‌بندی مغایرت را نشان می‌دهد. D تاریخچهٔ انقضا، رزرو، موجودی جاری، سهمیه، اعتبار و استرداد ثبت‌شده در فروشگاه را نشان می‌دهد. E پیام‌های در صف، وضعیت ارسال و هشدارهای عملیاتی را نشان می‌دهد.

## ۳. شواهد Callback و خطاها

در همان نشست SSH اجرا کنید. این فرمان از لاگ وب فقط زمان، مسیر بدون Query، روش و کد HTTP را خارج می‌کند. بازه ۰۹:۳۰ تا ۱۱:۱۰ به وقت تهران و معادل آن در UTC است.

```bash
sudo -n find /var/log/nginx -maxdepth 1 -type f -name 'hamidian-silver-access.log*' \
  -exec gzip -cdf -- {} + |
  awk '$5 ~ /^\/api\/(payment|v1\/payments)\/callback\/[0-9a-fA-F-]+(\/(zibal|mellat))?$/ {
    if ($2 !~ /^\[13\/Dec\/2026:/) next
    hhmm=substr($2,14,5)
    if (($3=="+0330]" && hhmm>="09:30" && hhmm<"11:10") ||
        ($3=="+0000]" && hhmm>="06:00" && hhmm<"07:40"))
      print substr($2,2),$3,substr($4,2),$5,$7
  }'

"${dc[@]}" logs --no-color --no-log-prefix \
  --since '2026-12-13T06:00:00Z' --until '2026-12-13T07:40:00Z' api |
  awk '
    /Order expiration sweep/ { expiration++ }
    /Order expiration sweep failed/ { expiration_errors++ }
    /IranDargah.*(unavailable|server error)/ { gateway_errors++ }
    /PrismaClient(KnownRequest|UnknownRequest|Initialization)Error/ { database_errors++ }
    END {
      print "expiration_sweep_log_lines=" expiration+0
      print "expiration_sweep_failures=" expiration_errors+0
      print "gateway_error_lines=" gateway_errors+0
      print "database_error_lines=" database_errors+0
    }'
```

وجود HTTP 303 در فروشگاه فقط رسیدن به مسیر بازگشت را نشان می‌دهد. مسیر فروشگاه حتی در بعضی خطاهای API پاسخ 303 می‌دهد. شمارندهٔ لاگ API به یک تلاش معین نسبت داده نمی‌شود. نتیجهٔ قطعی Verify را با `verifiedAt` و ثبت مغایرت، جزئیات تأیید درگاه و هر شناسهٔ درخواست قابل‌تطبیق بررسی کنید. نبود سطر لاگ به پوشش و زمان نگهداری لاگ وابسته است.

## ۴. استعلام سمت سرور بدون تأیید یا تغییر پرداخت

فقط پس از استخراج `authority` موفق از پنل، در همان نشست SSH اجرا کنید. این فرمان توکن موجود را داخل کانتینر می‌خواند و فقط فیلدهای تشخیصی را نمایش می‌دهد. نتیجهٔ استعلام استرداد یا تسویه با شواهد معتبر پنل جداگانه بررسی شود. `POST /v2/verifications` و مسیر Callback برای این مرحله مناسب نیستند، چون می‌توانند پرداخت را تأیید یا سفارش را تغییر دهند. [مستندات استعلام تأیید ایران‌درگاه](https://docs.irandargah.com/#verification-status)

```bash
read -r -p 'Successful gateway authority: ' pfx_authority
"${dc[@]}" exec -T api node - "$pfx_authority" <<'PFX_NODE'
const authority = process.argv[2];
const token = process.env.IRANDARGAH_API_TOKEN;
if (!/^[A-Za-z0-9_-]{1,255}$/.test(authority ?? '') ||
    process.env.IRANDARGAH_SANDBOX !== 'false' || !token?.startsWith('idg_live_')) {
  process.stderr.write('Expected a valid authority and the configured live gateway.\n');
  process.exit(1);
}
async function main() {
  for (const [resource, field] of [['transactions', 'transaction'], ['verifications', 'verification']]) {
    const response = await fetch('https://ipg.irandargah.com/v2/' + resource + '/' + encodeURIComponent(authority), {
      headers: { Authorization: 'Bearer ' + token, Accept: 'application/json' },
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
    });
    const data = await response.json();
    const value = data?.data?.[field];
    console.log(JSON.stringify({
      resource,
      http: response.status,
      code: data.status_code,
      success: data.success === true,
      authorityMatches: value?.authority === authority,
      amountRial: value?.amount,
      orderId: value?.order_id,
      state: value?.workflow_state ?? value?.status,
      hasReference: Boolean(value?.ref_id ?? value?.ref_code),
      verifiedAt: value?.verified_at,
    }));
  }
}
main().catch(() => {
  process.stderr.write('Read-only gateway inquiry failed.\n');
  process.exitCode = 1;
});
PFX_NODE
```

برای ادامه، SHA و تگ تصویر API، خروجی A تا E مربوط به سفارش‌های هدف، سطرهای Callback مربوط و نتیجهٔ خلاصهٔ استعلام لازم‌اند. پیش از هر بازیابی، نبود استرداد و مالکیت واحد تراکنش بررسی و نتیجه برای تأیید مدیر پروژه آماده می‌شود.
