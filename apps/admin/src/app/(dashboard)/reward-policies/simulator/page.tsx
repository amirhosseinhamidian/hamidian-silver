import { cookies } from 'next/headers';
import { AdminIcon } from '@/components/layout/admin-icon';
import { PolicySimulator } from '@/components/reward-policies/policy-simulator';
import { Alert } from '@/components/ui/alert';
import { ButtonLink } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { requireAdminSession } from '@/lib/auth/session';
import { SESSION_COOKIE_NAME } from '@/lib/auth/session-cookie';
import { readJsonResponse, requestAdminCatalog } from '@/lib/catalog/catalog-api';
import { formatCalendarDay, todayInTehran } from '@/lib/presentation/dual-calendar';
import { formatAdminDateTime, formatAdminInteger } from '@/lib/presentation/formatters';
import { parseRewardActivationTiming } from '@/lib/reward-policies/activation-timing';
import {
  asObject,
  policyDecisions,
  type PolicyReviewList,
} from '@/lib/reward-policies/policy-simulator';

const route = '/reward-policies/simulator';
export const dynamic = 'force-dynamic';

async function loadResource(path: string, token?: string) {
  if (!token) return null;
  try {
    const response = await requestAdminCatalog('/api/v1' + path, token);
    return response.ok ? await readJsonResponse(response) : null;
  } catch {
    return null;
  }
}

function versionOptions(
  data: unknown,
  active: number | null,
  now: Date,
  selected: number | null = active,
) {
  const options = new Map<string, { value: string; label: string }>();
  function add(version: number, status: string) {
    const value = String(version);
    options.set(value, {
      value,
      label: `نسخهٔ ${formatAdminInteger(version)}${status ? ` · ${status}` : ''}`,
    });
  }
  const items = asObject(data)?.items;
  if (active !== null) add(active, 'فعال');
  if (Array.isArray(items)) {
    for (const row of items) {
      const entry = asObject(row);
      if (
        typeof entry?.version !== 'number' ||
        !Number.isSafeInteger(entry.version) ||
        entry.version === active
      )
        continue;
      add(
        entry.version,
        !entry.publishedAt
          ? 'پیش‌نویس'
          : typeof entry.effectiveAt === 'string' && Date.parse(entry.effectiveAt) > +now
            ? 'زمان‌بندی‌شده'
            : 'منتشرشده',
      );
    }
  }
  if (selected !== null && !options.has(String(selected))) add(selected, '');
  return [...options.values()];
}

export default async function PolicySimulatorPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string | string[]; version?: string | string[] }>;
}) {
  const user = await requireAdminSession({ permissions: ['finance.read'], returnTo: route });
  const { page: rawPage, version: rawVersion } = await searchParams;
  const parsedVersion = Number(typeof rawVersion === 'string' ? rawVersion : undefined);
  const selectedVersion =
    Number.isInteger(parsedVersion) && parsedVersion > 0 && parsedVersion <= 2_147_483_647
      ? parsedVersion
      : null;
  const parsed = Number(Array.isArray(rawPage) ? rawPage[0] : rawPage);
  const page = Number.isInteger(parsed) && parsed >= 1 && parsed <= 10000 ? parsed : 1;
  const token = (await cookies()).get(SESSION_COOKIE_NAME)?.value;
  const [active, recentPolicies, referralPolicies, history] = await Promise.all([
    loadResource('/reward-policies/activation-timing', token),
    loadResource('/reward-policies?page=1', token),
    loadResource('/referral-reward-policies?page=1', token),
    loadResource('/reward-policies/policy-simulator/reviews?page=' + page, token),
  ]);
  const timing = parseRewardActivationTiming(active);
  const now = new Date();
  const clock = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Tehran',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  const defaultOccurredAt = `${formatCalendarDay(todayInTehran(now), 'persian')} ${clock.format(now)}`;
  const versions = versionOptions(
    recentPolicies,
    timing?.policyVersion ?? null,
    now,
    selectedVersion,
  );
  const referralActive = asObject(asObject(referralPolicies)?.active)?.version;
  const referralVersions = versionOptions(
    referralPolicies,
    typeof referralActive === 'number' ? referralActive : null,
    now,
  );
  const historyObject = asObject(history);
  const reviews =
    historyObject && Array.isArray(historyObject.items)
      ? (historyObject as unknown as PolicyReviewList)
      : null;

  return (
    <main className="admin-container space-y-5 py-6 sm:py-8 lg:py-10">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-3 text-2xl font-black sm:text-3xl">
            <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-[var(--admin-color-info-soft)] text-[var(--admin-color-info)]">
              <AdminIcon name="products" className="size-6" />
            </span>
            شبیه‌ساز مشترک
          </h1>
          <p className="mt-2 max-w-3xl text-sm leading-7 text-[var(--admin-color-muted)]">
            قیمت نهایی، پاداش و شرایط استفاده از اعتبار را برای یک سبد فرضی بررسی کنید. اجرای
            شبیه‌سازی اثری روی سفارش‌ها و موجودی مشتریان ندارد.
          </p>
        </div>
        <ButtonLink href="/customer-club" variant="outline" size="sm">
          بازگشت به باشگاه
        </ButtonLink>
      </header>
      {versions.length === 0 && (
        <Alert tone="warning">فعلاً نسخه‌ای برای شبیه‌سازی در دسترس نیست.</Alert>
      )}
      <PolicySimulator
        key={selectedVersion ?? 'active'}
        initialVersion={selectedVersion ?? timing?.policyVersion ?? null}
        versions={versions}
        referralVersions={referralVersions}
        activeReferralVersion={typeof referralActive === 'number' ? referralActive : null}
        defaultOccurredAt={defaultOccurredAt}
        canWrite={user.permissions.includes('finance.write')}
      />
      <Card title="بررسی‌های ثبت‌شده">
        {!reviews ? (
          <Alert tone="danger">دریافت بررسی‌های ثبت‌شده انجام نشد.</Alert>
        ) : reviews.items.length === 0 ? (
          <p className="text-sm text-[var(--admin-color-muted)]">
            بررسی ثبت‌شده‌ای در این صفحه وجود ندارد.
          </p>
        ) : (
          <ul className="space-y-3">
            {reviews.items.map((item) => (
              <li key={item.id}>
                <details className="rounded-lg border border-[var(--admin-color-border)] p-3">
                  <summary className="cursor-pointer text-sm font-semibold">
                    {item.mode === 'BASKET' ? 'سبد نمونه' : 'مرور تاریخی'}،{' '}
                    {policyDecisions[item.decision]}، {formatAdminDateTime(item.createdAt)}
                  </summary>
                  <p className="mt-2 text-xs">
                    شناسهٔ بررسی <bdi className="break-all">{item.id}</bdi>
                  </p>
                  <div className="mt-2 grid min-w-0 gap-3 lg:grid-cols-2">
                    <div className="min-w-0">
                      <h3 className="text-sm font-bold">ورودی ثبت‌شده</h3>
                      <pre
                        dir="ltr"
                        tabIndex={0}
                        className="max-h-80 overflow-auto whitespace-pre-wrap break-all p-2 text-xs"
                      >
                        {JSON.stringify(item.input, null, 2)}
                      </pre>
                    </div>
                    <div className="min-w-0">
                      <h3 className="text-sm font-bold">نتیجهٔ ثبت‌شده</h3>
                      <pre
                        dir="ltr"
                        tabIndex={0}
                        className="max-h-80 overflow-auto whitespace-pre-wrap break-all p-2 text-xs"
                      >
                        {JSON.stringify(item.result, null, 2)}
                      </pre>
                    </div>
                  </div>
                </details>
              </li>
            ))}
          </ul>
        )}
        {reviews && (page > 1 || reviews.hasMore) && (
          <nav aria-label="صفحه‌بندی بررسی‌ها" className="mt-3 flex flex-wrap items-center gap-2">
            {page > 1 && (
              <ButtonLink href={`${route}?page=${page - 1}`} size="sm" variant="outline">
                صفحهٔ قبل
              </ButtonLink>
            )}
            <span className="text-sm">صفحهٔ {formatAdminInteger(page)}</span>
            {reviews.hasMore && page < 10000 && (
              <ButtonLink href={`${route}?page=${page + 1}`} size="sm" variant="outline">
                صفحهٔ بعد
              </ButtonLink>
            )}
          </nav>
        )}
      </Card>
    </main>
  );
}
