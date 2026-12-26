import {
  CampaignsWorkspacePage,
  type CampaignWorkspacePageProps,
} from '@/components/campaigns/campaigns-workspace-page';

export const dynamic = 'force-dynamic';

export default async function FestivalManagementPage(
  props: CampaignWorkspacePageProps & {
    params: Promise<{ id: string }>;
  },
) {
  const { id } = await props.params;
  return <CampaignsWorkspacePage {...props} section="festivals" festivalManagementId={id} />;
}
