import { render, screen, within } from '@testing-library/react';
import { expect, it } from 'vitest';
import { formatAdminToman } from '@/lib/presentation/formatters';
import type { PolicyBasketQuote } from '@/lib/reward-policies/policy-simulator';
import { BasketPaymentSummary, BasketSimulationResult } from './policy-simulation-result';

const quote = {
  items: [],
  merchandiseToman: 120_000,
  merchandiseDiscountToman: 24_000,
  shippingToman: 0,
  shippingDiscountToman: 0,
  referralDiscountToman: 0,
  walletToman: 9_600,
  payableToman: 86_400,
  activationDelayDays: 7,
  campaignRevision: 1,
  promotionVersion: 1,
  remainingCampaignBudgetToman: 600_000,
  remainingReferralBudgetToman: 5_000,
  reward: {
    version: 17,
    enabled: true,
    purchaseRank: 'FIRST',
    grantRuleCode: 'first',
    redemptionBandCode: 'basic',
    rewardBaseToman: 86_400,
    redemptionBaseToman: 96_000,
    calculatedRewardToman: 8_640,
    estimatedRewardToman: 8_640,
    maxRedemptionToman: 9_600,
    existingOrderIncentivesToman: 24_000,
    remainingRewardBudgetToman: 30_000,
    existingIncentivesExceedLimit: false,
    expiryDays: 30,
  },
  referral: {
    referredBenefit: 'FUTURE_CREDIT',
    recipients: [
      {
        recipient: 'REFERRER',
        reason: 'UNCONFIRMED',
        ruleCode: null,
        eligibleToman: 0,
        amountToman: 0,
        expiryDays: null,
      },
    ],
    totalToman: 0,
  },
  risk: null,
  resolvedRiskVersion: null,
  warnings: ['REFERRAL_RISK_HOLD'],
  reviewId: null,
} satisfies PolicyBasketQuote;

it('separates today’s payment from future rewards and shows why referral credit is held', () => {
  render(
    <>
      <BasketPaymentSummary result={quote} />
      <BasketSimulationResult result={quote} />
    </>,
  );

  const payable = screen.getByText('مبلغ قابل پرداخت').parentElement!;
  expect(within(payable).getByText(formatAdminToman(86_400))).toBeInTheDocument();
  const purchase = screen.getByRole('row', { name: /پاداش خرید آینده/ });
  expect(within(purchase).getByText(formatAdminToman(8_640))).toBeInTheDocument();
  const referrer = screen.getByRole('row', { name: /پاداش معرف / });
  expect(within(referrer).getByText('در انتظار بررسی')).toBeInTheDocument();
  expect(within(referrer).getByText(/امتیاز ریسک/)).toBeInTheDocument();
});

it('compares policy versions and distinguishes an unavailable amount from zero', () => {
  const comparison = { ...quote, referral: null, reward: { ...quote.reward, version: 18 } };
  render(<BasketSimulationResult result={{ ...quote, comparison }} />);
  const versionComparison = screen.getByRole('region', { name: 'مقایسهٔ نتیجهٔ نسخه‌ها' });
  expect(
    within(versionComparison).getByRole('columnheader', { name: 'نسخهٔ ۱۸' }),
  ).toBeInTheDocument();
  const referrer = within(versionComparison).getByRole('row', { name: /پاداش معرف / });
  expect(within(referrer).getByText(formatAdminToman(0))).toBeInTheDocument();
  expect(within(referrer).getByText('در دسترس نیست')).toBeInTheDocument();
});
