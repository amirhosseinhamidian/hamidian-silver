import {
  CampaignsWorkspacePage,
  type CampaignWorkspacePageProps,
} from '@/components/campaigns/campaigns-workspace-page';
import { CampaignOverviewPage } from '@/components/campaigns/campaign-overview-page';

export const dynamic = 'force-dynamic';
export default async function CampaignsPage({ searchParams }: CampaignWorkspacePageProps) {
  const search = await searchParams;
  const managesActivities = [
    'id',
    'create',
    'view',
    'page',
    'q',
    'status',
    'sort',
    'fromTehran',
    'toTehran',
    'panel',
  ].some((key) => key in search);
  return managesActivities ? (
    <CampaignsWorkspacePage searchParams={searchParams} />
  ) : (
    <CampaignOverviewPage search={search} />
  );
}
