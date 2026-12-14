#!/usr/bin/env bash
set -euo pipefail

if [[ $# -ne 4 ]]; then
  echo 'Usage: bash PFX-check-reconciled-payment.sh ORDER ATTEMPT_ID AMOUNT_TOMAN BANK_REFERENCE' >&2
  exit 2
fi

order=$1
attempt=$2
amount=$3
reference=$4
if [[ ! $order =~ ^HS-[A-F0-9]{16}$ ||
      ! $attempt =~ ^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$ ||
      ! $amount =~ ^[1-9][0-9]{0,8}$ ||
      ! $reference =~ ^[A-Za-z0-9_-]{1,120}$ ]]; then
  echo 'Invalid order, attempt ID, amount or reference.' >&2
  exit 2
fi

sudo -v
project=/opt/hamidian-silver/current
dc=(sudo -n docker compose --project-name hamidian-silver-production
  --project-directory "$project"
  --env-file /etc/hamidian-silver/production.env
  -f "$project/compose.production.yaml")

authority=$("${dc[@]}" exec -T \
  -e PGOPTIONS='-c default_transaction_read_only=on -c statement_timeout=5000' \
  postgres sh -c 'exec psql -X -w -At -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" "$@"' sh \
  -v "order=$order" -v "attempt=$attempt" -v "amount=$amount" -v "reference=$reference" <<'SQL'
SELECT a.authority
FROM public.orders o
JOIN public.payments p ON p."orderId" = o.id
JOIN public.payment_attempts a ON a."paymentId" = p.id
JOIN public.payment_reconciliations r ON r."paymentAttemptId" = a.id
WHERE o."orderNumber" = :'order'
  AND a.id = :'attempt'::uuid
  AND a.provider = 'irandargah' AND r.provider = a.provider
  AND a."providerReference" = :'reference' AND r."providerReference" = :'reference'
  AND o."grandTotalToman" = :'amount'::integer AND p."amountToman" = :'amount'::integer
  AND a."amountToman" = :'amount'::integer AND r."amountToman" = :'amount'::integer
  AND a."verifiedAt" IS NOT NULL AND a.authority IS NOT NULL;
SQL
)

if [[ ! $authority =~ ^[A-Za-z0-9_-]{1,255}$ ]]; then
  echo 'The database did not return one matching payment authority.' >&2
  exit 1
fi

"${dc[@]}" exec -T api node - "$authority" "$order" "$amount" "$reference" <<'NODE'
const [authority, order, amount, reference] = process.argv.slice(2);
const token = process.env.IRANDARGAH_API_TOKEN;
if (!token?.startsWith('idg_live_') || process.env.IRANDARGAH_SANDBOX !== 'false') {
  process.stderr.write('Expected the configured live IranDargah terminal.\n');
  process.exit(1);
}

async function main() {
  const response = await fetch(
    'https://ipg.irandargah.com/v2/verifications/' + encodeURIComponent(authority),
    {
      headers: { Authorization: 'Bearer ' + token, Accept: 'application/json' },
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
    },
  );
  const data = await response.json();
  const value = data?.data?.verification;
  const authorityMatches = value?.authority === authority;
  const amountMatches = String(value?.amount) === String(Number(amount) * 10);
  const referenceMatches = String(value?.ref_id) === reference;
  const verified =
    response.ok && data?.success === true && data?.status_code === 200 &&
    authorityMatches && amountMatches && referenceMatches;
  console.log(JSON.stringify({
    order, http: response.status, code: data?.status_code,
    authorityMatches, amountMatches, referenceMatches, verified,
  }));
  if (!verified) process.exitCode = 1;
}

main().catch(() => {
  process.stderr.write('Read-only payment verification lookup failed.\n');
  process.exitCode = 1;
});
NODE
