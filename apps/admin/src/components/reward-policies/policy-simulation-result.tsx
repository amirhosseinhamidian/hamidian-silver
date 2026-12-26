import { AdminIcon } from '@/components/layout/admin-icon';
import { Alert } from '@/components/ui/alert';
import { Badge, type BadgeTone } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { TableScrollRegion } from '@/components/ui/data-table';
import { formatAdminInteger, formatAdminToman } from '@/lib/presentation/formatters';
import type {
  PolicyBasketQuote,
  PolicyBasketResult,
  PolicyHistoryResult,
} from '@/lib/reward-policies/policy-simulator';
import { riskLabels } from './policy-simulation-fields';

const warnings: Record<string, string> = {
  PROMOTION_MISSING: 'برای کمپین نمونه قانون تخفیف ذخیره نشده است.',
  CAMPAIGN_NOT_ACTIVE_AT_SAMPLE_TIME:
    'کمپین در زمان نمونه فعال نیست. نتیجهٔ تخفیف پیش‌نمایش قانون ذخیره‌شده است.',
  CAMPAIGN_BUDGET_EXHAUSTED: 'بودجهٔ تخفیف کمپین تمام شده است.',
  CAMPAIGN_BUDGET_LIMIT: 'ماندهٔ بودجه، تخفیف را کاهش داد.',
  CAMPAIGN_USE_LIMIT: 'سقف دفعات استفاده از کمپین پر شده است.',
  CAMPAIGN_CUSTOMER_USE_LIMIT: 'خریدار نمونه قبلاً از کوپن یا پیشنهاد خرید اول استفاده کرده است.',
  CAMPAIGN_COUPON_MISMATCH: 'وضعیت کوپن با قانون کمپین سازگار نیست.',
  CAMPAIGN_AUDIENCE: 'خریدار نمونه خارج از جامعهٔ کمپین است.',
  CAMPAIGN_CONDITIONS: 'کالا، مبلغ یا ترکیب سبد شرایط قانون کمپین را ندارد.',
  CAMPAIGN_QUOTA_EXHAUSTED: 'سهمیهٔ آزاد یکی از اقلام سبد کافی نیست.',
  CAMPAIGN_VARIANT_REQUIRED: 'برای بررسی پیشنهاد، مدل یا سایز کالای نمونه را مشخص کنید.',
  WALLET_LIMIT: 'طبق شرایط سبد، سقف مصرف یا حداقل پرداخت نقدی، اعتباری کسر نشد.',
  WALLET_COUPON_EXCLUDED: 'سیاست مصرف اعتبار با کوپن نمونه ترکیب نمی‌شود.',
  INCENTIVE_LIMIT_EXCEEDED: 'مشوق‌های این سفارش از ظرفیت یکی از سقف‌های مالی بیشترند.',
  PURCHASE_REWARD_LIMIT: 'سقف قانون یا ظرفیت دوره، پاداش خرید را کاهش داد.',
  PURCHASE_REWARD_REFERRAL_EXCLUDED: 'قانون معرفیِ اعمال‌شده با پاداش خرید ترکیب نمی‌شود.',
  REFERRAL_NOT_ELIGIBLE: 'سابقهٔ خرید معرف، خرید اول معرفی‌شونده یا شرط عدم معرفی خود برقرار نیست.',
  REFERRAL_RULE_CONDITIONS: 'اعتبار معرفی‌شونده با شرایط یا مشوق‌های سبد تطبیق ندارد.',
  REFERRAL_NO_UNEXPIRED_BUYER_RULE:
    'برای معرفی‌شونده قانون قابل استفاده در سن معرفی نمونه وجود ندارد.',
  REFERRER_RULE_CONDITIONS: 'قانون پاداش معرف با شرایط خرید یا مشوق‌های اعمال‌شده تطبیق ندارد.',
  REFERRAL_RETURN_PENDING: 'اعتبار خرید بعدی تا تعیین تکلیف مرجوعی در انتظار می‌ماند.',
  REFERRAL_DELIVERY_PENDING: 'اعتبار خرید بعدی پس از تحویل سفارش بررسی می‌شود.',
  REFERRAL_BUDGET_LIMIT: 'ظرفیت بودجهٔ معرفی یا مجموع مشوق‌ها کافی نیست.',
  REFERRAL_RISK_REVIEW: 'پاداش معرف به بازبینی ریسک نیاز دارد.',
  REFERRAL_RISK_HOLD: 'پاداش معرف به‌دلیل امتیاز ریسک در انتظار می‌ماند.',
  REFERRAL_RISK_REJECT: 'ارزیابی ریسک، پاداش معرف را رد می‌کند.',
};

const purchaseRanks = { FIRST: 'اول', SECOND: 'دوم', THIRD_OR_LATER: 'سوم یا بعدی' };
const riskActions = { ALLOW: 'مجاز', REVIEW: 'بازبینی', HOLD: 'تعلیق', REJECT: 'رد' };
const referralReasons = {
  AWARDED: 'واجد شرایط',
  PROGRAM_DISABLED: 'قانون فعال پیدا نشد',
  UNCONFIRMED: 'در انتظار تأیید یا فاقد شرایط اولیه',
  NO_MATCH: 'نامنطبق با شرایط',
  USE_LIMIT: 'سقف دفعات مصرف',
  BUDGET_LIMIT: 'سقف بودجه',
  VALUE_LIMIT: 'سقف مبلغ',
};

function Figures({ rows }: { rows: readonly [string, string][] }) {
  return (
    <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
      {rows.map(([label, value]) => (
        <div key={label} className="min-w-0 rounded-md bg-[var(--admin-color-surface-subtle)] p-3">
          <dt className="text-xs text-[var(--admin-color-muted)]">{label}</dt>
          <dd className="mt-1 break-words font-bold">
            <bdi>{value}</bdi>
          </dd>
        </div>
      ))}
    </dl>
  );
}

export function BasketPaymentSummary({ result }: { result: PolicyBasketQuote | null }) {
  return (
    <Card
      title={
        <span className="flex items-center gap-2">
          <AdminIcon name="finance" className="size-5 text-[var(--admin-color-info)]" /> نتیجهٔ
          شبیه‌سازی
        </span>
      }
    >
      {!result ? (
        <p className="text-sm leading-7 text-[var(--admin-color-muted)]">
          پس از محاسبه، مبلغ قابل پرداخت و پاداش خرید آینده اینجا نمایش داده می‌شوند.
        </p>
      ) : (
        <div className="space-y-5" aria-live="polite">
          <div className="rounded-xl bg-[var(--admin-color-info-soft)] px-4 py-5">
            <p className="text-sm font-bold">مبلغ قابل پرداخت</p>
            <p className="mt-2 text-2xl font-black text-[var(--admin-color-info)] [overflow-wrap:anywhere] xl:text-3xl">
              <bdi>{formatAdminToman(result.payableToman)}</bdi>
            </p>
          </div>
          <dl className="divide-y divide-[var(--admin-color-border)]">
            {[
              { label: 'جمع کالا', amount: result.merchandiseToman },
              { label: 'تخفیف کالا', amount: result.merchandiseDiscountToman, subtract: true },
              { label: 'هزینهٔ ارسال', amount: result.shippingToman },
              { label: 'تخفیف ارسال', amount: result.shippingDiscountToman, subtract: true },
              {
                label: 'هدیهٔ معرفی در این خرید',
                amount: result.referralDiscountToman,
                subtract: true,
              },
              { label: 'اعتبار مصرفی', amount: result.walletToman, subtract: true },
            ].map(({ label, amount, subtract }) => (
              <div
                key={label}
                className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1 py-2.5 text-sm"
              >
                <dt>{label}</dt>
                <dd className="font-semibold">
                  <bdi>
                    {subtract && amount > 0 ? '−' : ''}
                    {formatAdminToman(amount)}
                  </bdi>
                </dd>
              </div>
            ))}
          </dl>
          <div className="rounded-xl bg-[var(--admin-color-success-soft)] px-4 py-4 text-[var(--admin-color-success)]">
            <div className="flex items-center gap-2 text-sm font-bold">
              <AdminIcon name="gift" className="size-5" /> پاداش خرید آینده
            </div>
            <p className="mt-2 text-xl font-black [overflow-wrap:anywhere]">
              <bdi>{formatAdminToman(result.reward.estimatedRewardToman)}</bdi>
            </p>
            <p className="mt-1 text-xs leading-6">
              پس از احراز شرایط و فعال‌سازی، برای خرید بعدی قابل مصرف است.
            </p>
          </div>
        </div>
      )}
    </Card>
  );
}

type IncentiveRow = {
  name: string;
  tone: BadgeTone;
  status: string;
  amount: number | null;
  limit: number | null;
  reason: string;
};

function IncentiveTable({ result }: { result: PolicyBasketQuote }) {
  const { reward, referral, warnings: issues } = result;
  const has = (reason: string) => issues.includes(reason);
  const reasonFor = (codes: string[], fallback: string) => {
    const code = codes.find(has);
    return code ? warnings[code] : fallback;
  };
  const wallet: IncentiveRow = {
    name: 'مصرف کیف پول',
    tone: result.walletToman ? 'success' : 'neutral',
    status: result.walletToman ? 'قابل اعمال' : 'اعمال نشد',
    amount: result.walletToman,
    limit: reward.maxRedemptionToman,
    reason: result.walletToman
      ? 'طبق ماندهٔ قابل مصرف و پلکان سیاست محاسبه شد.'
      : reasonFor(
          ['WALLET_COUPON_EXCLUDED', 'WALLET_LIMIT'],
          'در شرایط این سناریو اعتباری مصرف نشد.',
        ),
  };
  const purchase: IncentiveRow = {
    name: 'پاداش خرید آینده',
    tone: reward.estimatedRewardToman > 0 ? 'success' : 'neutral',
    status: reward.estimatedRewardToman > 0 ? 'قابل تخصیص' : 'تخصیص نیافت',
    amount: reward.estimatedRewardToman,
    limit: reward.remainingRewardBudgetToman,
    reason: reasonFor(
      ['PURCHASE_REWARD_REFERRAL_EXCLUDED', 'INCENTIVE_LIMIT_EXCEEDED', 'PURCHASE_REWARD_LIMIT'],
      reward.estimatedRewardToman > 0
        ? 'بر اساس اقلام واجد شرایط و مرتبهٔ خرید برآورد شد.'
        : 'در شرایط این سناریو پاداش خرید محاسبه نشد.',
    ),
  };
  const referralRows = (['REFERRER', 'REFERRED'] as const).map((recipient): IncentiveRow => {
    const isReferrer = recipient === 'REFERRER';
    const isDeferred = isReferrer || referral?.referredBenefit === 'FUTURE_CREDIT';
    const row = referral?.recipients.find((line) => line.recipient === recipient);
    const name = isReferrer ? 'پاداش معرف' : 'مزیت معرفی‌شونده';
    if (!referral) {
      return {
        name,
        tone: 'neutral',
        status: 'محاسبه نشده',
        amount: null,
        limit: null,
        reason: 'در این سناریو سیاست معرفی انتخاب نشده است.',
      };
    }
    const pending =
      row?.reason === 'UNCONFIRMED' &&
      isDeferred &&
      !has('REFERRAL_NOT_ELIGIBLE') &&
      (has('REFERRAL_RISK_HOLD') ||
        has('REFERRAL_RISK_REVIEW') ||
        has('REFERRAL_RETURN_PENDING') ||
        has('REFERRAL_DELIVERY_PENDING')) &&
      !has('REFERRAL_RISK_REJECT');
    const awarded = row?.reason === 'AWARDED' && row.amountToman > 0;
    return {
      name,
      tone: pending ? 'warning' : awarded ? 'success' : 'neutral',
      status: pending ? 'در انتظار بررسی' : awarded ? 'واجد شرایط' : 'فاقد شرایط',
      amount: row?.amountToman ?? 0,
      limit: result.remainingReferralBudgetToman ?? null,
      reason: !row
        ? reasonFor(['REFERRAL_NO_UNEXPIRED_BUYER_RULE'], 'قانون قابل اعمال برای این نقش پیدا نشد.')
        : row.reason === 'UNCONFIRMED'
          ? reasonFor(
              [
                'REFERRAL_NOT_ELIGIBLE',
                ...(isDeferred
                  ? [
                      'REFERRAL_RISK_REJECT',
                      'REFERRAL_RISK_HOLD',
                      'REFERRAL_RISK_REVIEW',
                      'REFERRAL_RETURN_PENDING',
                      'REFERRAL_DELIVERY_PENDING',
                    ]
                  : []),
              ],
              referralReasons.UNCONFIRMED,
            )
          : awarded
            ? isDeferred
              ? 'به صورت اعتبار خرید بعدی برآورد شد.'
              : 'در مبلغ همین خرید لحاظ شد.'
            : referralReasons[row.reason],
    };
  });
  const rows = [purchase, wallet, ...referralRows];
  if (result.campaignRevision !== null) {
    const amount = result.merchandiseDiscountToman + result.shippingDiscountToman;
    rows.push({
      name: 'تخفیف کمپین نمونه',
      tone: amount > 0 ? 'success' : 'neutral',
      status: amount > 0 ? 'برآورد تخفیف' : 'اعمال نشد',
      amount,
      limit: result.remainingCampaignBudgetToman,
      reason: reasonFor(
        Object.keys(warnings).filter(
          (key) => key.startsWith('CAMPAIGN_') || key === 'PROMOTION_MISSING',
        ),
        amount > 0
          ? 'قانون تخفیف روی اقلام واجد شرایط محاسبه شد.'
          : 'در شرایط این سناریو تخفیفی محاسبه نشد.',
      ),
    });
  }
  return (
    <Card
      title={
        <span className="flex items-center gap-2">
          <AdminIcon name="gift" className="size-5 text-[var(--admin-color-info)]" />
          نتیجهٔ مشوق‌ها
        </span>
      }
    >
      <div className="relative min-w-0">
        <TableScrollRegion label="جدول نتیجهٔ مشوق‌ها">
          <table className="w-full min-w-[38rem] border-collapse text-start text-sm">
            <thead className="bg-[var(--admin-color-info-soft)]">
              <tr>
                {['مشوق', 'وضعیت', 'مبلغ', 'سقف یا بودجه', 'دلیل'].map((label) => (
                  <th key={label} scope="col" className="p-3 text-start">
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--admin-color-border)]">
              {rows.map(({ name, status, tone, amount, limit, reason }) => (
                <tr key={name}>
                  <th scope="row" className="p-3 text-start font-semibold">
                    {name}
                  </th>
                  <td className="p-3">
                    <Badge tone={tone} dot>
                      {status}
                    </Badge>
                  </td>
                  <td className="p-3">
                    <bdi>{amount === null ? 'در دسترس نیست' : formatAdminToman(amount)}</bdi>
                  </td>
                  <td className="p-3">
                    <bdi>{limit === null ? 'در دسترس نیست' : formatAdminToman(limit)}</bdi>
                  </td>
                  <td className="p-3 text-xs leading-6">{reason}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableScrollRegion>
      </div>
      <p className="mt-3 text-xs leading-6 text-[var(--admin-color-muted)]">
        بودجهٔ کمپین و معرفی پیش از اعمال سبد است. بودجهٔ معرفی برای هر دو طرف مشترک است. سقف کیف
        پول، حداکثر مصرف در همین سناریو است.
      </p>
    </Card>
  );
}

function PolicyComparison({
  result,
  comparison,
}: {
  result: PolicyBasketQuote;
  comparison: PolicyBasketQuote;
}) {
  const rows = [
    ['مبلغ قابل پرداخت', result.payableToman, comparison.payableToman],
    [
      'پاداش خرید آینده',
      result.reward.estimatedRewardToman,
      comparison.reward.estimatedRewardToman,
    ],
    ['مصرف کیف پول', result.walletToman, comparison.walletToman],
    [
      'پاداش معرف',
      result.referral?.recipients.find((line) => line.recipient === 'REFERRER')?.amountToman,
      comparison.referral?.recipients.find((line) => line.recipient === 'REFERRER')?.amountToman,
    ],
    [
      'مزیت معرفی‌شونده',
      result.referral?.recipients.find((line) => line.recipient === 'REFERRED')?.amountToman,
      comparison.referral?.recipients.find((line) => line.recipient === 'REFERRED')?.amountToman,
    ],
  ] as const;
  return (
    <Card title="مقایسهٔ دو نسخه برای همین سبد">
      <div className="relative min-w-0">
        <TableScrollRegion label="مقایسهٔ نتیجهٔ نسخه‌ها">
          <table className="w-full min-w-[26rem] border-collapse text-sm">
            <thead className="bg-[var(--admin-color-surface-subtle)]">
              <tr>
                <th scope="col" className="p-3 text-start">
                  نتیجه
                </th>
                {[result, comparison].map(({ reward }) => (
                  <th key={reward.version} scope="col" className="p-3 text-start">
                    نسخهٔ {formatAdminInteger(reward.version)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--admin-color-border)]">
              {rows.map(([label, first, second]) => (
                <tr key={label}>
                  <th scope="row" className="p-3 text-start font-semibold">
                    {label}
                  </th>
                  {[first, second].map((amount, index) => (
                    <td key={index} className="p-3">
                      <bdi>{amount == null ? 'در دسترس نیست' : formatAdminToman(amount)}</bdi>
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </TableScrollRegion>
      </div>
      {comparison.warnings.length > 0 && (
        <ul className="mt-3 list-inside list-disc space-y-1 text-xs leading-6">
          {comparison.warnings.map((reason) => (
            <li key={reason}>{warnings[reason] ?? reason}</li>
          ))}
        </ul>
      )}
    </Card>
  );
}

export function BasketSimulationResult({ result }: { result: PolicyBasketResult }) {
  const { reward, referral, risk } = result;
  return (
    <div className="space-y-5">
      <IncentiveTable result={result} />
      {result.comparison && <PolicyComparison result={result} comparison={result.comparison} />}
      <details className="space-y-4 rounded-xl border border-[var(--admin-color-border)] bg-[var(--admin-color-surface)] p-4">
        <summary className="cursor-pointer font-bold">ریز محاسبات و سیاست‌های استفاده‌شده</summary>
        <div className="relative min-w-0">
          <TableScrollRegion label="ریز قیمت و مشوق اقلام">
            <table className="w-full min-w-[43rem] text-start text-sm">
              <thead>
                <tr className="text-right">
                  {[
                    'کالا / واریانت',
                    'تعداد',
                    'پیش‌فرض هر واحد',
                    'قیمت هر واحد',
                    'تخفیف کالا',
                    'اعتبار معرفی',
                    'کیف پول',
                  ].map((label) => (
                    <th key={label} scope="col" className="p-2">
                      {label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {result.items.map((line) => (
                  <tr
                    key={JSON.stringify([line.productSlug, line.variantSku])}
                    className="border-t border-[var(--admin-color-border)]"
                  >
                    <th scope="row" className="p-2 text-start font-medium">
                      <bdi>{line.variantSku ?? line.productSlug}</bdi>
                    </th>
                    <td className="p-2">{formatAdminInteger(line.quantity)}</td>
                    <td className="p-2">
                      {line.defaultPriceToman === null
                        ? 'تنظیم نشده'
                        : formatAdminToman(line.defaultPriceToman)}
                    </td>
                    <td className="p-2">{formatAdminToman(line.unitPriceToman)}</td>
                    <td className="p-2">{formatAdminToman(line.merchandiseDiscountToman)}</td>
                    <td className="p-2">{formatAdminToman(line.referralDiscountToman)}</td>
                    <td className="p-2">{formatAdminToman(line.walletToman)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableScrollRegion>
        </div>
        <Card
          title="پاداش و مصرف اعتبار"
          description={`نسخهٔ سیاست ${formatAdminInteger(reward.version)}، خرید ${purchaseRanks[reward.purchaseRank]}`}
        >
          <Figures
            rows={[
              ['مبلغ واجد شرایط پاداش', formatAdminToman(reward.rewardBaseToman)],
              ['پاداش پیش از سقف', formatAdminToman(reward.calculatedRewardToman)],
              ['سقف قابل تخصیص', formatAdminToman(reward.remainingRewardBudgetToman)],
              ['پاداش برآوردی', formatAdminToman(reward.estimatedRewardToman)],
              ['مبلغ واجد شرایط مصرف', formatAdminToman(reward.redemptionBaseToman)],
              ['حداکثر مصرف نمونه', formatAdminToman(reward.maxRedemptionToman)],
              [
                'فعال‌سازی پس از تحویل',
                result.activationDelayDays === 0
                  ? 'بلافاصله'
                  : `${formatAdminInteger(result.activationDelayDays)} روز`,
              ],
              ['مهلت سیاست پاداش', `${formatAdminInteger(reward.expiryDays)} روز`],
              ['کد قانون پاداش', reward.grantRuleCode ?? 'قانون منطبق پیدا نشد'],
              ['کد پلکان مصرف', reward.redemptionBandCode ?? 'پلکان منطبق پیدا نشد'],
            ]}
          />
        </Card>
        {referral && (
          <Card title="اعتبار معرفی و ریسک">
            <ul className="space-y-2 text-sm">
              {referral.recipients.map((line) => (
                <li key={line.recipient}>
                  {line.recipient === 'REFERRER' ? 'معرف' : 'معرفی‌شونده'}،{' '}
                  {formatAdminToman(line.amountToman)}، {referralReasons[line.reason]}
                  {line.recipient === 'REFERRED' &&
                    line.amountToman > 0 &&
                    (referral.referredBenefit === 'FUTURE_CREDIT'
                      ? '، اعتبار خرید بعدی'
                      : '، هدیهٔ خرید اول')}
                  {line.expiryDays ? `، مهلت ${formatAdminInteger(line.expiryDays)} روز` : ''}
                  {line.ruleCode && (
                    <>
                      ، قانون <bdi>{line.ruleCode}</bdi>
                    </>
                  )}
                </li>
              ))}
            </ul>
            {risk && (
              <div className="mt-3 space-y-2 text-sm">
                <p>
                  تصمیم ریسک {riskActions[risk.action]}، امتیاز {formatAdminInteger(risk.score)}
                </p>
                <p>
                  نسخهٔ ریسک{' '}
                  {result.resolvedRiskVersion === null
                    ? 'پیش‌فرض سامانه'
                    : formatAdminInteger(result.resolvedRiskVersion)}
                </p>
                {risk.evidence.length > 0 && (
                  <ul className="list-inside list-disc">
                    {risk.evidence.map((entry) => (
                      <li key={entry.code}>
                        {riskLabels[entry.code]}، امتیاز {formatAdminInteger(entry.weight)}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </Card>
        )}
        {result.warnings.length > 0 && (
          <Alert tone="warning" title="هشدارهای سناریو">
            <ul className="list-inside list-disc">
              {result.warnings.map((reason) => (
                <li key={reason}>{warnings[reason] ?? <bdi>{reason}</bdi>}</li>
              ))}
            </ul>
          </Alert>
        )}
      </details>
    </div>
  );
}

export function HistorySimulationResult({ result }: { result: PolicyHistoryResult }) {
  return (
    <Card
      title={result.pendingOnly ? 'برآورد پاداش در صف انتظار' : 'مرور تاریخی پاداش خرید'}
      description={`نسخهٔ سیاست ${formatAdminInteger(result.version)}`}
    >
      <Figures
        rows={[
          ['سفارش‌های نمونه', formatAdminInteger(result.scannedOrders)],
          ['سفارش‌های ارزیابی‌شده', formatAdminInteger(result.evaluatedOrders)],
          [
            result.pendingOnly ? 'فاقد شواهد یا شرایط' : 'بدون شواهد کافی',
            formatAdminInteger(result.withoutEvidence),
          ],
          ...(!result.pendingOnly
            ? [
                ['پاداش نمونهٔ ثبت‌شده', formatAdminToman(result.recordedRewardToman)] as [
                  string,
                  string,
                ],
              ]
            : []),
          ['برآورد نسخهٔ جدید در نمونه', formatAdminToman(result.estimatedRewardToman)],
          ['سفارش‌های برخوردکرده به سقف', formatAdminInteger(result.limitedOrders)],
        ]}
      />
      {!result.evaluatedOrders && (
        <p className="mt-3 text-sm">در این بازه دادهٔ کافی برای برآورد وجود ندارد.</p>
      )}
      {result.truncated && (
        <p className="mt-3 text-sm">
          حداکثر {formatAdminInteger(result.pendingOnly ? 12 : 100)} سفارش اول بررسی شدند.
        </p>
      )}
      {result.pendingOnly && (
        <p className="mt-3 text-sm">
          جمع نمونه برآورد مستقل سفارش‌ها با ماندهٔ فعلی سقف‌هاست. سقف دوره بین این سفارش‌ها پخش
          نشده است.
        </p>
      )}
      <p className="mt-3 text-xs text-[var(--admin-color-muted)]">
        اثرانگشت دادهٔ محاسبه <bdi className="break-all">{result.fingerprint}</bdi>
      </p>
    </Card>
  );
}
