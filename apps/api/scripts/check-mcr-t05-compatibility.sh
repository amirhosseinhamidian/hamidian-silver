#!/usr/bin/env bash
set -euo pipefail

repo_root="$(git -C "$(dirname "${BASH_SOURCE[0]}")" rev-parse --show-toplevel)"
baseline=b53de8c446bd5cf02fa3b02a4b60d673e20a74bc
pgbin="${MCR_PG_BIN:-$(pg_config --bindir)}"
prisma="$repo_root/node_modules/.bin/prisma"
tsx="$repo_root/node_modules/.bin/tsx"
smoke=apps/api/scripts/campaign-compatibility-smoke.ts
inventory="$repo_root/apps/api/scripts/campaign-legacy-inventory.sql"
[[ -x "$prisma" && -x "$tsx" && -x "$pgbin/initdb" ]]

workspace="$(mktemp -d "${TMPDIR:-/tmp}/hamidian-mcr-t05.XXXXXX")"
snapshot="$workspace/baseline"
cluster="$workspace/pg"
started=false
cleanup() {
  if [[ "$started" == true ]]; then
    "$pgbin/pg_ctl" -D "$cluster" -m fast -w stop >/dev/null
  fi
  rm -rf -- "$workspace"
}
trap cleanup EXIT
mkdir -p "$snapshot"

git -C "$repo_root" archive "$baseline" prisma.config.ts apps/api/package.json apps/api/tsconfig.json \
  apps/api/prisma/schema.prisma apps/api/prisma/migrations apps/api/src | tar -xf - -C "$snapshot"
ln -s "$repo_root/node_modules" "$snapshot/node_modules"
ln -s "$repo_root/apps/api/node_modules" "$snapshot/apps/api/node_modules"
mkdir -p "$snapshot/apps/api/scripts"
cp "$repo_root/$smoke" "$snapshot/$smoke"

export TZ=UTC NODE_ENV=test SMS_PROVIDER=disabled PAYMENT_PROVIDER=disabled SHIPPING_PROVIDER=disabled
export PGHOST=127.0.0.1 PGUSER=mcr_fixture
PGPORT="$(python3 -c 'import socket; s = socket.socket(); s.bind(("127.0.0.1", 0)); print(s.getsockname()[1])')"
PGPASSWORD="$(openssl rand -hex 18)"
export PGPORT PGPASSWORD
(umask 077; printf '%s\n' "$PGPASSWORD" > "$workspace/fixture-password")
"$pgbin/initdb" -D "$cluster" -U "$PGUSER" -A scram-sha-256 --pwfile="$workspace/fixture-password" \
  --locale=C --encoding=UTF8 > "$workspace/initdb.log"
"$pgbin/pg_ctl" -D "$cluster" -l "$workspace/postgres.log" \
  -o "-h $PGHOST -p $PGPORT -c unix_socket_directories='' -c timezone=UTC -c log_timezone=UTC" -w start
started=true
"$pgbin/createdb" hamidian_mcr_t05_upgrade
"$pgbin/createdb" hamidian_mcr_t05_clean

use_database() {
  export PGDATABASE="$1"
  export DATABASE_URL="postgresql://$PGUSER:$PGPASSWORD@$PGHOST:$PGPORT/$PGDATABASE?schema=public"
}

read_inventory() {
  "$pgbin/psql" -XqAt -v ON_ERROR_STOP=1 -f "$inventory" > "$1"
}

cd "$repo_root"
use_database hamidian_mcr_t05_upgrade
evidence="$workspace/legacy.sha256"
printf '\nPreparing the populated baseline %s\n' "$baseline"
(
  cd "$snapshot"
  "$prisma" migrate deploy > "$workspace/baseline-migrate.log" 2>&1 || { cat "$workspace/baseline-migrate.log"; exit 1; }
  "$prisma" generate
  "$tsx" --tsconfig apps/api/tsconfig.json "$smoke" mcr-seed "$evidence"
)
read_inventory "$workspace/before.json"
jq -e '
  ([.campaigns[] | select(.role == "MIXED" and (.reviewReasons | index("MIXED_EVIDENCE")))] | length) == 1
  and ([.campaigns[] | select(.role == "SALES" and .reserved == 1 and .quoteCount == 1
       and (.reviewReasons | index("OPEN_QUOTA_RESERVATION")))] | length) == 1
  and ([.campaigns[] | select(.captured == 1 and .manualSold == 1 and .promotionVersion == 1)] | length) == 1
  and (.festivalConflicts | length) == 1
' "$workspace/before.json" >/dev/null

printf '\nApplying the additive migration to the populated baseline\n'
"$prisma" migrate deploy
read_inventory "$workspace/after.json"
cmp "$workspace/before.json" "$workspace/after.json"
(
  cd "$snapshot"
  "$tsx" --tsconfig apps/api/tsconfig.json "$smoke" mcr-expanded-legacy "$evidence"
)
"$prisma" generate
"$tsx" --tsconfig apps/api/tsconfig.json "$smoke" mcr-candidate "$evidence"
read_inventory "$workspace/with-new-activities.json"
jq -c '{counts, festivalOverlapPairs: (.festivalConflicts | length)}' "$workspace/with-new-activities.json"
jq -e '
  ([.campaigns[] | select(.contractVersion == 2) | .role] | sort) == ["FESTIVAL", "MARKETING", "SALES"]
  and ([.campaigns[] | select(.slug == "mar17-write-with-baseline") | [.contractVersion, .role]]
       == [[1, "UNCLASSIFIED"]])
' "$workspace/with-new-activities.json" >/dev/null || {
  jq -c '[.campaigns[] | {slug, contractVersion, role, reviewReasons}]' "$workspace/with-new-activities.json"
  exit 1
}
jq -S '.campaigns' "$workspace/before.json" > "$workspace/before-fixtures.json"
jq -S '[.campaigns[] | select(.contractVersion == 1 and .slug != "mar17-write-with-baseline")]' \
  "$workspace/with-new-activities.json" > "$workspace/after-fixtures.json"
cmp "$workspace/before-fixtures.json" "$workspace/after-fixtures.json"

printf '\nRetrying migration and inventory, then checking the old reader\n'
"$prisma" migrate deploy
read_inventory "$workspace/retry.json"
cmp "$workspace/with-new-activities.json" "$workspace/retry.json"
(cd "$snapshot"; "$tsx" --tsconfig apps/api/tsconfig.json "$smoke" mcr-rollback "$evidence")

printf '\nVerifying a clean installation independently\n'
use_database hamidian_mcr_t05_clean
"$prisma" migrate deploy > "$workspace/clean-migrate.log" 2>&1 || { cat "$workspace/clean-migrate.log"; exit 1; }
"$prisma" migrate status
read_inventory "$workspace/clean.json"
jq -e '.campaigns == [] and .counts == [] and .festivalConflicts == []' "$workspace/clean.json" >/dev/null
printf 'MCR-T05 compatibility check passed.\n'
