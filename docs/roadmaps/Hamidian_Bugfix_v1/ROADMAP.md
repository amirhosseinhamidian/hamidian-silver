# Hamidian Bugfix v1 — Execution roadmap

Scope: HG-BUG-001..025 only. Tracker is the requirements source; this roadmap defines proposed sequencing. All tasks start OPEN. No production deployment, merge, push, real payments, real SMS or destructive DB operations without explicit approval.

## Phase 0 — Baseline

- Read AGENTS.md and repository docs; inspect git status, branch, recent commits, package scripts, existing tests and feature flags. Do not discard work or assume main is latest. Report baseline and proposed dedicated branch `fix/hamidian-ux-maintenance-v1`; create only from confirmed base. Preserve existing SOF/campaign changes; do not silently merge unrelated work.
- Identify actual components, endpoints, schema and tests for each task. Reproduce reported defects where possible; record existing failures separately. Use isolated local database and test credentials. Confirm migration and rollback strategy before schema changes.
- Update PROGRESS.md with evidence; stop for approval of baseline/branch before implementation if base is ambiguous.

## Execution phases

### A — ایمنی و تعمیرات

HG-BUG-025

### B — گالری و فیلتر موبایل

HG-BUG-001, HG-BUG-002, HG-BUG-003, HG-BUG-004, HG-BUG-011

### C — صفحه محصول و ناوبری

HG-BUG-005, HG-BUG-006, HG-BUG-007, HG-BUG-008, HG-BUG-009, HG-BUG-010

### D — حساب و ورود

HG-BUG-012, HG-BUG-013, HG-BUG-014, HG-BUG-016, HG-BUG-017

### E — سبد، آدرس و پرداخت

HG-BUG-018, HG-BUG-020, HG-BUG-019, HG-BUG-015

### F — محتوا و پنل مدیریت

HG-BUG-022, HG-BUG-021, HG-BUG-023, HG-BUG-024

## Phase gates and safety

- Implement one phase at a time; update PROGRESS.md per task with files, tests, results, limitations and manual QA. Stop after each phase for user review. No task marked verified solely from code inspection. Keep commits scoped; no automatic push.
- A: enforce state on API, workers and relevant mutations; preserve payment callbacks/reconciliation; test concurrency, idempotency, authorization, recovery and independent 503 fallback. Never acknowledge a callback as durable if not persisted. Define safe behavior for DB downtime, existing reservations and queued jobs; seek approval if business policy is unclear. Test Nginx fallback locally, not production.
- B/C: mobile RTL, safe areas, browser Back, touch pan vs swipe, autoplay pause during interaction and reduced motion, accessibility, no layout overflow. Preserve desktop and existing product SEO.
- D: OTP fallback, no secret logging, real notification channel semantics, order state and empty states.
- E: preserve existing saved carts, server-calculated totals, stock, discounts, wallet, shipping, order snapshots and payment idempotency. Test gateway and card-to-card using mocks/sandbox, expiry and duplicate callbacks. Never overwrite account identity with another recipient. No real financial transactions.
- F: article create/edit limit scoped to relevant routes; test below/above 500 KB and document byte convention; published articles only; independent uploads and admin themes.
- Final regression: run repository-supported lint, typecheck, unit/integration/E2E, builds and migration checks. Manual mobile QA on Android Chrome/iOS Safari where available; report unavailable devices explicitly. Test guest/auth, mobile/desktop, empty/loading/error, permissions and normal-mode checkout. Produce release checklist, migration/rollback plan and known limitations; await approval before release.
- Out of scope: storefront dark mode, unrelated campaign/SOF features, new business policies and unsupported features shown in mockups. Do not change production or invent passing tests.
