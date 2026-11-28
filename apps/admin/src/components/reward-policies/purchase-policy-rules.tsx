import type { components } from '@hamidian/contracts';
import { Badge } from '@/components/ui/badge';
import { formatAdminToman } from '@/lib/presentation/formatters';
import { purchaseRanks } from '@/lib/reward-policies/referral-reward-policy';

const rate = new Intl.NumberFormat('fa-IR', { style: 'percent', maximumFractionDigits: 2 });

type Definition = components['schemas']['RewardPolicyDefinitionDto'];

function range(rule: { minimumToman: number; maximumExclusiveToman?: number | null }) {
  const lower = `از ${formatAdminToman(rule.minimumToman)}`;
  return rule.maximumExclusiveToman == null
    ? `${lower} به بالا`
    : `${lower} تا کمتر از ${formatAdminToman(rule.maximumExclusiveToman)}`;
}

export function PurchasePolicyRules({ definition }: Readonly<{ definition: Definition }>) {
  return (
    <div className="space-y-3 text-sm">
      <section>
        <h3 className="font-semibold">کسب پاداش</h3>
        {definition.grantRules.length ? (
          <ul className="divide-y divide-[var(--admin-color-border)]">
            {definition.grantRules.map((rule) => (
              <li key={rule.code} className="flex flex-wrap items-center gap-2 py-2">
                <span>{purchaseRanks.find(({ value }) => value === rule.purchaseRank)?.label}</span>
                <strong>
                  {rule.method === 'PERCENT'
                    ? rate.format(rule.value / 10_000)
                    : formatAdminToman(rule.value)}
                </strong>
                <span>{range(rule)}</span>
                <span>سقف {formatAdminToman(rule.capToman)}</span>
                {!rule.enabled && <Badge tone="neutral">غیرفعال</Badge>}
              </li>
            ))}
          </ul>
        ) : (
          <p>قانون کسب پاداش در این نسخه ثبت نشده است.</p>
        )}
        <p>بودجهٔ ماهانهٔ پاداش {formatAdminToman(definition.budget.rewardPerPeriodToman)}</p>
      </section>
      <section>
        <h3 className="font-semibold">پلکان مصرف اعتبار</h3>
        {definition.redemptionBands.length ? (
          <ul className="divide-y divide-[var(--admin-color-border)]">
            {definition.redemptionBands.map((band) => (
              <li key={band.code} className="flex flex-wrap items-center gap-2 py-2">
                <span>{range(band)}</span>
                <span>حداقل ماندهٔ فعال {formatAdminToman(band.minimumAvailableToman ?? 0)}</span>
                <span>
                  {band.rateBps == null
                    ? 'بدون سقف درصدی'
                    : `سقف درصدی ${rate.format(band.rateBps / 10_000)}`}
                </span>
                <span>
                  {band.capToman == null
                    ? 'بدون سقف مبلغی'
                    : `سقف مبلغی ${formatAdminToman(band.capToman)}`}
                </span>
                {!band.enabled && <Badge tone="neutral">غیرفعال</Badge>}
              </li>
            ))}
          </ul>
        ) : (
          <p>پلکان مصرف در این نسخه ثبت نشده است.</p>
        )}
      </section>
    </div>
  );
}
