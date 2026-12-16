import { CampaignOverviewPage } from '@/components/campaigns/campaign-overview-page';
import type { OverviewSearch } from '@/lib/campaigns/campaign-overview';

export const dynamic = 'force-dynamic';
export default async function CampaignCalendarPage({
  searchParams,
}: {
  searchParams: Promise<OverviewSearch>;
}) {
  return <CampaignOverviewPage search={await searchParams} full />;
}
