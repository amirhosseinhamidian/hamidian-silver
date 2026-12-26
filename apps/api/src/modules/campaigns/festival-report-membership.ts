import { Prisma, type Campaign, type CampaignLanding } from '../../generated/prisma/client';
import { festivalLandingMemberQuery, storedFestivalMembership } from './festival-membership';
import { readFestivalPublication } from './festival-publication';

type MembershipBasis = 'FIXED' | 'DYNAMIC' | 'UNAVAILABLE';
type Scope = Pick<Campaign, 'allProducts' | 'productIds' | 'categoryIds'>;
type Window = {
  starts: Date;
  ends: Date;
  scope: Scope;
  landing: NonNullable<ReturnType<typeof readFestivalPublication>>['landing'];
};
const empty = Prisma.sql`SELECT NULL::uuid AS id, NULL::timestamptz AS starts, NULL::timestamptz AS ends WHERE FALSE`;

function object(value: Prisma.JsonValue) {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : null;
}

export async function festivalReportMembership(
  tx: Prisma.TransactionClient,
  campaign: Campaign,
  landing: CampaignLanding | null,
): Promise<{ sql: Prisma.Sql; basis: MembershipBasis }> {
  const revisions = await tx.campaignRevision.findMany({
    where: { campaignId: campaign.id },
    select: { recordedAt: true, snapshot: true },
    orderBy: { version: 'asc' },
  });
  const windows: Window[] = [];
  let open: Window | undefined;
  for (const { recordedAt, snapshot: raw } of revisions) {
    const snapshot = object(raw);
    if (!snapshot) continue;
    const publication = readFestivalPublication(snapshot.publishedLanding);
    if (
      open &&
      ((typeof snapshot.status === 'string' && snapshot.status !== 'ACTIVE') || publication)
    ) {
      if (recordedAt < open.ends) open.ends = recordedAt;
      open = undefined;
    }
    if (snapshot.status !== 'ACTIVE' || !publication || typeof snapshot.endsAt !== 'string')
      continue;
    const ends = new Date(snapshot.endsAt);
    if (!(ends > recordedAt)) continue;
    open = {
      starts: recordedAt,
      ends,
      landing: publication.landing,
      scope: {
        allProducts:
          typeof snapshot.allProducts === 'boolean' ? snapshot.allProducts : campaign.allProducts,
        productIds: Array.isArray(snapshot.productIds)
          ? snapshot.productIds.filter((id): id is string => typeof id === 'string')
          : campaign.productIds,
        categoryIds: Array.isArray(snapshot.categoryIds)
          ? snapshot.categoryIds.filter((id): id is string => typeof id === 'string')
          : campaign.categoryIds,
      },
    };
    windows.push(open);
  }
  // Legacy festivals can predate publication snapshots. Use their saved collection within the recorded window.
  if (!windows.length && landing && ['ACTIVE', 'PAUSED', 'ENDED'].includes(campaign.status)) {
    const saved =
      readFestivalPublication(landing.publication)?.landing ??
      (campaign.activityVersion !== 2 ? landing : null);
    if (saved)
      windows.push({
        starts: campaign.startsAt,
        ends: campaign.endsAt,
        landing: saved,
        scope: campaign,
      });
  }
  const usable = windows.filter(({ starts, ends }) => starts < ends);
  if (!usable.length) return { sql: empty, basis: 'UNAVAILABLE' };
  const basis = usable.every(({ landing: value }) => {
    const membership = storedFestivalMembership(value.filters);
    return membership ? membership.fixedIds !== undefined : value.collectionMode === 'MANUAL';
  })
    ? 'FIXED'
    : 'DYNAMIC';
  const sql = Prisma.join(
    usable.map(
      ({ starts, ends, landing: value, scope }) => Prisma.sql`
    SELECT id, ${starts}::timestamptz AS starts, ${ends}::timestamptz AS ends
      FROM (${festivalLandingMemberQuery(scope, value)}) member
  `,
    ),
    ' UNION ALL ',
  );
  return { sql, basis };
}
