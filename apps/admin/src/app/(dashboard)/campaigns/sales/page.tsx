import {
  CampaignsWorkspacePage,
  type CampaignWorkspacePageProps,
} from '@/components/campaigns/campaigns-workspace-page';

export const dynamic = 'force-dynamic';

export default function SalesCampaignsPage(props: CampaignWorkspacePageProps) {
  return <CampaignsWorkspacePage {...props} section="sales" />;
}
