export const campaignSectionPaths = {
  festivals: '/campaigns/festivals',
  sales: '/campaigns/sales',
  marketing: '/campaigns/marketing',
} as const;

export type CampaignListView = keyof typeof campaignSectionPaths;

export const festivalThemesPath = '/campaigns/festivals/themes';

type CampaignQuery = Readonly<Record<string, string | string[] | undefined>>;

export function campaignListView(value: unknown): CampaignListView | undefined {
  if (typeof value === 'string' && Object.hasOwn(campaignSectionPaths, value))
    return value as CampaignListView;
}

export function campaignsPath(view?: CampaignListView, params: CampaignQuery = {}) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (key === 'view' || value === undefined) continue;
    for (const item of Array.isArray(value) ? value : [value]) query.append(key, item);
  }
  const path = view ? campaignSectionPaths[view] : '/campaigns';
  return query.size ? `${path}?${query}` : path;
}

export function campaignListPath(view?: CampaignListView, params?: CampaignQuery) {
  return campaignsPath(view, view ? params : { ...params, panel: 'activities' });
}

export function campaignDetailView(campaign: {
  activityRole?: string;
  kind: string;
  managementPurpose?: string | null;
}): CampaignListView | undefined {
  if (campaign.kind === 'FESTIVAL') return 'festivals';
  if (campaign.managementPurpose === 'SALES' || campaign.activityRole === 'SALES') return 'sales';
  if (campaign.kind === 'MARKETING' || campaign.activityRole === 'MARKETING') return 'marketing';
}
