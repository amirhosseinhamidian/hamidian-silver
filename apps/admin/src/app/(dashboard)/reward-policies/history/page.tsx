import { cookies } from 'next/headers';
import { PurchasePolicyPublish } from '@/components/reward-policies/purchase-policy-publish';
import { PurchasePolicyRules } from '@/components/reward-policies/purchase-policy-rules';
import { Alert } from '@/components/ui/alert';
import { ButtonLink } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { requireAdminSession } from '@/lib/auth/session';
import { SESSION_COOKIE_NAME } from '@/lib/auth/session-cookie';
import { readJsonResponse, requestAdminCatalog } from '@/lib/catalog/catalog-api';
import { formatAdminDateTime, formatAdminInteger } from '@/lib/presentation/formatters';
import type { PolicyVersion, PolicyVersionPage } from '@/lib/reward-policies/wallet-operations';

export const dynamic = 'force-dynamic';
const path = '/reward-policies/history';

function validVersion(value: number) {
  return Number.isInteger(value) && value > 0 && value <= 2_147_483_647;
}

function timing(policy: PolicyVersion) {
  return [
    policy.definition.enabled ? 'فعال' : 'غیرفعال',
    formatAdminInteger(policy.definition.activationDelayDays ?? 7) + ' روز پس از تحویل',
    formatAdminInteger(policy.definition.expiryDays) + ' روز پس از فعال‌سازی',
  ];
}

export default async function RewardPolicyHistory({
  searchParams,
}: Readonly<{
  searchParams: Promise<{ page?: string; version?: string; compare?: string }>;
}>) {
  const user = await requireAdminSession({ permissions: ['finance.read'], returnTo: path });
  const query = await searchParams;
  const requested = Number(query.page);
  const page = Number.isInteger(requested) && requested >= 1 && requested <= 10_000 ? requested : 1;
  const version = Number(query.version);
  const selected = validVersion(version);
  const compare = Number(query.compare);
  const comparing = selected && validVersion(compare) && compare !== version;
  const pageHref = (number: number) =>
    `${path}?page=${number}${selected ? `&version=${version}` : ''}${comparing ? `&compare=${compare}` : ''}`;
  const token = (await cookies()).get(SESSION_COOKIE_NAME)?.value;
  async function read<T>(suffix: string): Promise<T | null> {
    if (!token) return null;
    try {
      const response = await requestAdminCatalog(`/api/v1/reward-policies${suffix}`, token);
      return response.ok ? ((await readJsonResponse(response)) as T) : null;
    } catch {
      return null;
    }
  }
  const [history, detail, baseline] = await Promise.all([
    read<PolicyVersionPage>(`?page=${page}`),
    selected ? read<PolicyVersion>(`/${version}`) : null,
    comparing ? read<PolicyVersion>(`/${compare}`) : null,
  ]);
  const [before, after] =
    baseline && detail ? [baseline, detail].sort((a, b) => a.version - b.version) : [null, null];
  return (
    <main className="admin-container space-y-6 py-6 sm:py-8 lg:py-10">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-black sm:text-3xl">تاریخچهٔ تنظیمات پاداش</h1>
        <ButtonLink href="/reward-policies" size="sm" variant="outline">
          پاداش خرید
        </ButtonLink>
      </header>
      {selected && (
        <Card title={`تنظیمات نسخهٔ ${formatAdminInteger(version)}`} id="version-detail">
          {detail ? (
            <div className="space-y-3">
              <dl className="grid gap-2 text-sm sm:grid-cols-2">
                <dt>صدور پاداش</dt>
                <dd>{detail.definition.enabled ? 'فعال' : 'غیرفعال'}</dd>
                <dt>زمان فعال‌سازی</dt>
                <dd>
                  {(detail.definition.activationDelayDays ?? 7) === 0
                    ? 'بلافاصله پس از تحویل'
                    : `${formatAdminInteger(detail.definition.activationDelayDays ?? 7)} روز پس از تحویل`}
                </dd>
                <dt>مهلت مصرف</dt>
                <dd>{formatAdminInteger(detail.definition.expiryDays)} روز پس از فعال‌سازی</dd>
                <dt>زمان اثرگذاری</dt>
                <dd>{detail.effectiveAt ? formatAdminDateTime(detail.effectiveAt) : 'پیش‌نویس'}</dd>
                {detail.publishedById && (
                  <>
                    <dt>شناسهٔ منتشرکننده</dt>
                    <dd>
                      <bdi>{detail.publishedById}</bdi>
                    </dd>
                  </>
                )}
              </dl>
              <PurchasePolicyRules definition={detail.definition} />
              {user.permissions.includes('finance.write') && (
                <ButtonLink
                  href={`/reward-policies?base=${detail.version}#purchase-policy-draft`}
                  variant="outline"
                  size="sm"
                >
                  ساخت پیش‌نویس از این نسخه
                </ButtonLink>
              )}
              {!detail.publishedAt && user.permissions.includes('finance.write') ? (
                <PurchasePolicyPublish
                  key={detail.version}
                  version={detail.version}
                  effectiveAt={detail.requestedEffectiveAt}
                />
              ) : (
                <ButtonLink
                  href={`/reward-policies/simulator?version=${detail.version}`}
                  variant="outline"
                  size="sm"
                >
                  شبیه‌سازی این نسخه
                </ButtonLink>
              )}
            </div>
          ) : (
            <Alert tone="danger">دریافت جزئیات نسخه انجام نشد.</Alert>
          )}
        </Card>
      )}
      {comparing && (
        <Card title="مقایسهٔ نسخه‌های سیاست" id="version-comparison">
          {before && after ? (
            <div className="grid gap-5 lg:grid-cols-2">
              {[before, after].map((item, index) => (
                <section
                  key={item.version}
                  className="min-w-0 space-y-4 rounded-lg border border-[var(--admin-color-border)] p-4"
                >
                  <h3 className="font-bold">
                    {index === 0 ? 'نسخهٔ قدیمی‌تر' : 'نسخهٔ جدیدتر'} ·{' '}
                    {formatAdminInteger(item.version)}
                  </h3>
                  <dl className="space-y-2 text-sm">
                    {timing(item).map((value, field) => (
                      <div key={field} className="flex flex-wrap justify-between gap-2">
                        <dt>{['صدور پاداش', 'فعال‌سازی', 'مهلت مصرف'][field]}</dt>
                        <dd className="font-semibold">{value}</dd>
                      </div>
                    ))}
                  </dl>
                  <PurchasePolicyRules definition={item.definition} />
                </section>
              ))}
            </div>
          ) : (
            <Alert tone="warning">یکی از نسخه‌ها برای مقایسه در دسترس نیست.</Alert>
          )}
        </Card>
      )}
      <Card title="نسخه‌های سیاست پاداش">
        {!history ? (
          <Alert tone="danger">دریافت تاریخچه انجام نشد.</Alert>
        ) : history.items.length ? (
          <ul className="divide-y divide-[var(--admin-color-border)]">
            {history.items.map((item) => (
              <li
                key={item.version}
                className="flex flex-wrap items-center justify-between gap-3 py-3"
              >
                <div className="text-sm">
                  <strong>نسخهٔ {formatAdminInteger(item.version)}</strong>
                  <p>
                    {item.effectiveAt
                      ? `اثرگذاری از ${formatAdminDateTime(item.effectiveAt)}`
                      : `پیش‌نویس ${formatAdminDateTime(item.createdAt)}`}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <ButtonLink
                    href={`${path}?page=${page}&version=${item.version}#version-detail`}
                    size="sm"
                    variant="outline"
                  >
                    مشاهدهٔ تنظیمات
                  </ButtonLink>
                  {selected && item.version !== version && (
                    <ButtonLink
                      href={`${path}?page=${page}&version=${version}&compare=${item.version}#version-comparison`}
                      size="sm"
                      variant="outline"
                    >
                      مقایسهٔ دو نسخه
                    </ButtonLink>
                  )}
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm">در این صفحه نسخه‌ای ثبت نشده است.</p>
        )}
        {history && (page > 1 || history.hasMore) && (
          <nav aria-label="صفحه‌بندی نسخه‌ها" className="mt-4 flex flex-wrap items-center gap-3">
            {page > 1 && (
              <ButtonLink href={pageHref(page - 1)} size="sm" variant="outline">
                صفحهٔ قبل
              </ButtonLink>
            )}
            <span className="text-sm">صفحهٔ {formatAdminInteger(page)}</span>
            {history.hasMore && page < 10_000 && (
              <ButtonLink href={pageHref(page + 1)} size="sm" variant="outline">
                صفحهٔ بعد
              </ButtonLink>
            )}
          </nav>
        )}
      </Card>
    </main>
  );
}
