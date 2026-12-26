import {
  CampaignsWorkspacePage,
  type CampaignWorkspacePageProps,
} from '@/components/campaigns/campaigns-workspace-page';

export const dynamic = 'force-dynamic';

export default async function SalesCampaignManagementPage(
  props: CampaignWorkspacePageProps & {
    params: Promise<{ id: string }>;
  },
) {
  const { id } = await props.params;
  return <CampaignsWorkspacePage {...props} section="sales" salesManagementId={id} />;
}
