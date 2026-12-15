import {
  CampaignsWorkspacePage,
  type CampaignWorkspacePageProps,
} from '@/components/campaigns/campaigns-workspace-page';

export const dynamic = 'force-dynamic';

export default function MarketingCampaignsPage(props: CampaignWorkspacePageProps) {
  return <CampaignsWorkspacePage {...props} section="marketing" />;
}
