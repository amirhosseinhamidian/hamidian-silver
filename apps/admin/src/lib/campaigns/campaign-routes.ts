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

function campaignPath(path: string, params: CampaignQuery) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (key === 'view' || value === undefined) continue;
    for (const item of Array.isArray(value) ? value : [value]) query.append(key, item);
  }
  return query.size ? `${path}?${query}` : path;
}

export function campaignsPath(view?: CampaignListView, params: CampaignQuery = {}) {
  return campaignPath(view ? campaignSectionPaths[view] : '/campaigns', params);
}

export function festivalManagementPath(id: string, params: CampaignQuery = {}) {
  return campaignPath(`${campaignSectionPaths.festivals}/${encodeURIComponent(id)}`, params);
}

export function salesCampaignManagementPath(id: string, params: CampaignQuery = {}) {
  return campaignPath(`${campaignSectionPaths.sales}/${encodeURIComponent(id)}`, params);
}

export function salesCampaignPublicUrl(slug: string) {
  const origin =
    process.env.NEXT_PUBLIC_STOREFRONT_URL ||
    (process.env.NODE_ENV === 'development' ? 'http://localhost:3001' : 'https://hamidian.shop');
  return new URL(`/campaigns/${encodeURIComponent(slug)}`, origin).toString();
}

export function campaignListPath(view?: CampaignListView, params?: CampaignQuery) {
  return campaignsPath(view, view ? params : { ...params, panel: 'activities' });
}

export function publicCampaignLandingPath(slug: string | undefined) {
  return slug ? `/campaigns/${slug}` : '';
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
