import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import { isDirectAttribution, normalizeAttributionToken } from './attribution';
import { assertAvailableCampaignDestination } from './campaign-destination';
import type { CampaignLinkDto, CreateCampaignLinkDto } from './dto/attribution.dto';

const publicPath = /^\/(?:$|(?:products|categories|brands|guide)(?:\/[^/]+)?\/?$)/;
const campaignLandingPath = /^\/campaigns\/[a-z0-9]+(?:-[a-z0-9]+)*\/?$/;
const giftFinderPath = /^\/gift-finder\/?$/;
const giftParameterSlug = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const destinationParameters = new Set(['page', 'category', 'brand', 'country', 'sort']);

export function parseCampaignDestination(origin: string, destination: string): URL {
  if (
    !destination.startsWith('/') ||
    destination.startsWith('//') ||
    /[\\\p{Cc}]/u.test(destination)
  ) {
    throw new BadRequestException('Choose a public storefront path.');
  }
  const url = new URL(destination, origin);
  const landing = campaignLandingPath.test(url.pathname);
  const giftFinder = giftFinderPath.test(url.pathname);
  if (
    url.origin !== origin ||
    (!publicPath.test(url.pathname) && !landing && !giftFinder) ||
    /%2f|%5c/i.test(url.pathname)
  ) {
    throw new BadRequestException('Choose a public storefront path.');
  }
  for (const [key, value] of url.searchParams) {
    if (key.toLowerCase().startsWith('utm_'))
      throw new ConflictException('The destination already contains tracking parameters.');
    const supported = giftFinder
      ? ((key === 'collection' && value.length <= 64) ||
          (key === 'preset' && value.length <= 48)) &&
        giftParameterSlug.test(value)
      : destinationParameters.has(key) && (!landing || key === 'page');
    if (!supported || url.searchParams.getAll(key).length > 1) {
      throw new BadRequestException(
        'The destination contains an unsupported or repeated parameter.',
      );
    }
  }
  return url;
}

export function buildCampaignUrl(origin: string, input: CreateCampaignLinkDto): CampaignLinkDto {
  const url = parseCampaignDestination(origin, input.destination);
  const source = normalizeAttributionToken(input.source);
  const medium = normalizeAttributionToken(input.medium);
  const campaign = normalizeAttributionToken(input.campaign);
  const campaignId = normalizeAttributionToken(input.campaignId, 64);
  const content = normalizeAttributionToken(input.content);
  if (
    !source ||
    !medium ||
    !campaign ||
    !campaignId ||
    (input.content?.trim() && !content) ||
    isDirectAttribution(source, medium)
  ) {
    throw new BadRequestException(
      'Campaign identifiers and sources must use valid campaign labels.',
    );
  }
  url.searchParams.set('utm_source', source);
  url.searchParams.set('utm_medium', medium);
  url.searchParams.set('utm_campaign', campaign);
  url.searchParams.set('utm_id', campaignId);
  if (content) url.searchParams.set('utm_content', content);
  return { url: url.toString(), campaign, campaignId };
}

export async function ensureCampaignLinkIdentity(
  db: Pick<Prisma.TransactionClient, 'campaignLinkIdentity'>,
  id: string,
  campaign: string,
): Promise<void> {
  await db.campaignLinkIdentity.createMany({ data: [{ id, campaign }], skipDuplicates: true });
  const identity = await db.campaignLinkIdentity.findUnique({ where: { id } });
  if (identity?.campaign !== campaign) {
    throw new ConflictException(
      'This campaign identifier or name is already assigned to another campaign.',
    );
  }
}

@Injectable()
export class CampaignLinksService {
  constructor(
    private readonly config: ConfigService,
    private readonly prisma: PrismaService,
  ) {}

  async create(input: CreateCampaignLinkDto): Promise<CampaignLinkDto> {
    const defaultOrigin =
      this.config.get('NODE_ENV') === 'production'
        ? 'https://hamidian.shop'
        : 'http://localhost:3001';
    const origin = new URL(this.config.get<string>('STOREFRONT_PUBLIC_ORIGIN') ?? defaultOrigin)
      .origin;
    const link = buildCampaignUrl(origin, input);
    const destination = new URL(link.url);
    const page = destination.searchParams.get('page');
    if (page !== null && (!/^[1-9]\d{0,3}$/.test(page) || Number(page) > 1000))
      throw new BadRequestException('Choose a supported campaign destination page.');
    await assertAvailableCampaignDestination(
      this.prisma,
      destination,
      new Date(),
      this.config.get<boolean>('CAMPAIGN_V2_CHECKOUT_ENABLED') === true &&
        this.config.get<boolean>('CAMPAIGN_PROMOTIONS_ENABLED') !== false,
    );
    await ensureCampaignLinkIdentity(this.prisma, link.campaignId, link.campaign);
    return link;
  }
}
