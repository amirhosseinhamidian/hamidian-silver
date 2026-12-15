import { isNonNegativeTomanInt } from '../../common/toman';
import { percentage } from '../reward-policies/reward-policy-engine';
import {
  referralRecipients,
  type ReferralRecipient,
  type ReferralRewardDefinitionDto,
  type ReferralRewardPreviewDto,
  type ReferralRewardPreviewLineDto,
  type ReferralRewardRuleDto,
  type ReferralRewardSampleDto,
} from './dto/referral-reward-policy.dto';

const basisPointsPerUnit = 10_000;
export class ReferralRewardPolicyError extends Error {}
type ReferralSample = ReferralRewardSampleDto & { offerCampaignIds?: readonly string[] };

function overlappingRules(left: ReferralRewardRuleDto, right: ReferralRewardRuleDto) {
  const categoriesOverlap =
    !left.allowedCategoryIds.length ||
    !right.allowedCategoryIds.length ||
    left.allowedCategoryIds.some((id) =>
      right.allowedCategoryIds.some((other) => other.toLowerCase() === id.toLowerCase()),
    );
  const campaignsOverlap =
    (!left.campaignIds.length && !right.campaignIds.length) ||
    (left.allowCampaign &&
      right.allowCampaign &&
      (!left.campaignIds.length ||
        !right.campaignIds.length ||
        left.campaignIds.some((id) =>
          right.campaignIds.some((other) => other.toLowerCase() === id.toLowerCase()),
        )));
  return (
    left.enabled &&
    right.enabled &&
    left.recipient === right.recipient &&
    left.priority === right.priority &&
    (left.purchaseRank === 'ANY' ||
      right.purchaseRank === 'ANY' ||
      left.purchaseRank === right.purchaseRank) &&
    categoriesOverlap &&
    campaignsOverlap &&
    left.minimumToman < (right.maximumExclusiveToman ?? Infinity) &&
    right.minimumToman < (left.maximumExclusiveToman ?? Infinity) &&
    (left.startsAt ? Date.parse(left.startsAt) : -Infinity) <
      (right.endsAt ? Date.parse(right.endsAt) : Infinity) &&
    (right.startsAt ? Date.parse(right.startsAt) : -Infinity) <
      (left.endsAt ? Date.parse(left.endsAt) : Infinity)
  );
}

export function validateReferralRewardPolicy(definition: ReferralRewardDefinitionDto) {
  const codes = new Set<string>();
  for (const rule of definition.rules) {
    if (codes.has(rule.code))
      throw new ReferralRewardPolicyError(`کد قانون ${rule.code} تکراری است.`);
    codes.add(rule.code);
    if (rule.maximumExclusiveToman != null && rule.maximumExclusiveToman <= rule.minimumToman) {
      throw new ReferralRewardPolicyError(
        `مرز بالای قانون ${rule.code} باید از حداقل مبلغ بیشتر باشد.`,
      );
    }
    if (rule.method === 'PERCENT' && rule.value > basisPointsPerUnit) {
      throw new ReferralRewardPolicyError(`نرخ قانون ${rule.code} باید حداکثر ۱۰۰ درصد باشد.`);
    }
    if (rule.startsAt && rule.endsAt && Date.parse(rule.endsAt) <= Date.parse(rule.startsAt)) {
      throw new ReferralRewardPolicyError(`پایان قانون ${rule.code} باید بعد از زمان شروع باشد.`);
    }
    if (!rule.allowCampaign && rule.campaignIds.length) {
      throw new ReferralRewardPolicyError(
        `برای محدود کردن قانون ${rule.code} به کمپین‌های مشخص، ترکیب با کمپین را فعال کنید.`,
      );
    }
  }
  if (definition.enabled && !definition.rules.some(({ enabled }) => enabled)) {
    throw new ReferralRewardPolicyError('برای فعال کردن برنامه دست‌کم یک قانون فعال تعریف کنید.');
  }
  // Explicit-mode definitions use the new validation. Published legacy JSON stays replayable.
  if (!definition.referredBenefit) return;
  if (
    definition.rules.some(
      (rule) =>
        rule.enabled &&
        rule.recipient === 'REFERRED' &&
        rule.purchaseRank !== 'FIRST' &&
        rule.purchaseRank !== 'ANY',
    )
  )
    throw new ReferralRewardPolicyError(
      'سفارش مبنای معرفی، خرید اول دوست است. مرتبهٔ خرید را بررسی کنید.',
    );
  if (
    definition.rules.some((rule, index) =>
      definition.rules.slice(0, index).some((other) => overlappingRules(rule, other)),
    )
  )
    throw new ReferralRewardPolicyError(
      'دو قانون فعال هم‌اولویت برای یک دریافت‌کننده هم‌پوشانی دارند. بازه یا اولویت را تغییر دهید.',
    );
}

function candidate(rule: ReferralRewardRuleDto, sample: ReferralSample, now: number) {
  const rank =
    sample.purchaseRank === 1 ? 'FIRST' : sample.purchaseRank === 2 ? 'SECOND' : 'THIRD_OR_LATER';
  const campaigns = (
    sample.offerCampaignIds?.length
      ? sample.offerCampaignIds
      : sample.campaignId
        ? [sample.campaignId]
        : []
  ).map((id) => id.toLowerCase());
  if (
    !rule.enabled ||
    (rule.purchaseRank !== 'ANY' && rule.purchaseRank !== rank) ||
    (rule.startsAt && Date.parse(rule.startsAt) > now) ||
    (rule.endsAt && Date.parse(rule.endsAt) <= now) ||
    (sample.couponApplied && !rule.allowCoupon) ||
    (sample.purchaseRewardApplied && !rule.allowPurchaseReward) ||
    (campaigns.length > 0 && !rule.allowCampaign) ||
    (rule.campaignIds.length &&
      !rule.campaignIds.some((id) => campaigns.includes(id.toLowerCase())))
  )
    return null;

  const scope = new Set(rule.allowedCategoryIds.map((id) => id.toLowerCase()));
  const eligibleToman = sample.lines.reduce(
    (sum, line) =>
      !scope.size || line.categoryIds.some((id) => scope.has(id.toLowerCase()))
        ? sum + line.eligibleToman
        : sum,
    0,
  );
  if (
    !eligibleToman ||
    eligibleToman < rule.minimumToman ||
    eligibleToman >= (rule.maximumExclusiveToman ?? Infinity)
  )
    return null;
  return { rule, eligibleToman };
}

function empty(
  recipient: ReferralRecipient,
  reason: ReferralRewardPreviewLineDto['reason'],
): ReferralRewardPreviewLineDto {
  return { recipient, reason, ruleCode: null, eligibleToman: 0, amountToman: 0, expiryDays: null };
}

export function evaluateReferralRewards(
  definition: ReferralRewardDefinitionDto,
  sample: ReferralSample,
): ReferralRewardPreviewDto {
  validateReferralRewardPolicy(definition);
  const eligibleTotal = sample.lines.reduce((sum, line) => sum + line.eligibleToman, 0);
  if (!isNonNegativeTomanInt(eligibleTotal))
    throw new ReferralRewardPolicyError('مجموع مبلغ نمونه از محدودهٔ معتبر سفارش خارج است.');
  const now = Date.parse(sample.occurredAt);
  if (!Number.isFinite(now))
    throw new ReferralRewardPolicyError('زمان معتبر برای پرداخت نمونه وارد کنید.');
  const usage = new Map(sample.usage.map((row) => [row.ruleCode, row]));
  if (
    sample.usage.some((row) => !definition.rules.some(({ code }) => code === row.ruleCode)) ||
    sample.usage.reduce((sum, row) => sum + BigInt(row.committedToman), 0n) >
      BigInt(sample.programCommittedToman)
  ) {
    throw new ReferralRewardPolicyError('تعهد هر قانون باید در مجموع تعهد قبلی برنامه لحاظ شود.');
  }
  if (!definition.enabled || !sample.confirmed) {
    return {
      ...(definition.referredBenefit && { referredBenefit: definition.referredBenefit }),
      recipients: referralRecipients.map((recipient) =>
        empty(recipient, definition.enabled ? 'UNCONFIRMED' : 'PROGRAM_DISABLED'),
      ),
      totalToman: 0,
    };
  }

  const matches = definition.rules
    .map((rule) => candidate(rule, sample, now))
    .filter((match) => match !== null)
    .sort(
      (left, right) =>
        (definition.referredBenefit === 'FUTURE_CREDIT'
          ? referralRecipients.indexOf(left.rule.recipient) -
            referralRecipients.indexOf(right.rule.recipient)
          : 0) ||
        right.rule.priority - left.rule.priority ||
        left.rule.code.localeCompare(right.rule.code, 'en'),
    );
  let remaining = Math.max(
    0,
    Math.min(
      definition.periodBudgetToman - sample.programCommittedToman,
      sample.remainingIncentiveToman,
    ),
  );
  const recipients = new Map(
    referralRecipients.map((recipient) => [recipient, empty(recipient, 'NO_MATCH')]),
  );
  for (const { rule, eligibleToman } of matches) {
    if (recipients.get(rule.recipient)?.ruleCode) continue;
    const used = usage.get(rule.code);
    const beforeCaps = rule.method === 'FIXED' ? rule.value : percentage(eligibleToman, rule.value);
    const useLimit = (used?.recipientUses ?? 0) >= rule.maxUsesPerRecipient;
    const budget = Math.max(
      0,
      Math.min(remaining, rule.periodBudgetToman - (used?.committedToman ?? 0)),
    );
    const amountToman = useLimit ? 0 : Math.min(budget, beforeCaps, rule.capToman);
    recipients.set(rule.recipient, {
      recipient: rule.recipient,
      ruleCode: rule.code,
      eligibleToman,
      amountToman,
      expiryDays: amountToman ? rule.expiryDays : null,
      reason: amountToman
        ? 'AWARDED'
        : useLimit
          ? 'USE_LIMIT'
          : !budget
            ? 'BUDGET_LIMIT'
            : 'VALUE_LIMIT',
    });
    remaining -= amountToman;
  }
  const rows = Array.from(recipients.values());
  return {
    ...(definition.referredBenefit && { referredBenefit: definition.referredBenefit }),
    recipients: rows,
    totalToman: rows.reduce((sum, row) => sum + row.amountToman, 0),
  };
}
