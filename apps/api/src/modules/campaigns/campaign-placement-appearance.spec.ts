import { ValidationPipe } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client';
import { CampaignBannerSlot } from '../../generated/prisma/enums';
import { validateCampaignPlacementAppearance } from './campaign-placement-appearance';
import { CampaignLandingDraftDto } from './dto/campaign-landing.dto';

const tx = {} as Pick<Prisma.TransactionClient, 'media'>;

describe('campaign placement appearance', () => {
  it('accepts all independent slots and checks position bounds and duplicate slots at the HTTP boundary', async () => {
    const pipe = new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    });
    const campaign = {
      slug: 'festival-slots',
      title: 'جشنواره',
      story: 'معرفی جشنواره',
      seoMode: 'RECURRING',
      collectionMode: 'FILTERED',
      manualProductSlugs: [],
      filters: {},
    };
    const valid = Object.values(CampaignBannerSlot).map((slot) => ({ slot, priority: 1 }));
    const validate = (placements: unknown) =>
      pipe.transform(
        { ...campaign, placements },
        { type: 'body', metatype: CampaignLandingDraftDto },
      );
    await expect(validate(valid)).resolves.toMatchObject({ placements: valid });
    await expect(validate([valid[0], valid[0]])).rejects.toThrow();
    await expect(
      validate([
        {
          slot: 'HOME_HERO',
          priority: 1,
          appearance: { display: { homePosition: 0, textBackgroundOpacity: 101 } },
        },
      ]),
    ).rejects.toThrow();
  });

  it('preserves false for the optional countdown and normalizes a public CTA', async () => {
    await expect(
      validateCampaignPlacementAppearance(tx, 'COUNTDOWN', {
        display: {
          ctaLabel: ' دیدن مجموعه ',
          ctaPath: ' /products?sort=newest ',
          showCountdown: false,
        },
      }),
    ).resolves.toMatchObject({
      display: { ctaLabel: 'دیدن مجموعه', ctaPath: '/products?sort=newest', showCountdown: false },
    });
  });

  it('rejects unsupported placement settings and partial or external CTAs', async () => {
    await expect(
      validateCampaignPlacementAppearance(tx, 'NAVIGATION', {
        display: { showCountdown: false },
      }),
    ).rejects.toThrow('unavailable for this placement');
    await expect(
      validateCampaignPlacementAppearance(tx, 'COUNTDOWN', {
        display: { ctaPath: '/products' },
      }),
    ).rejects.toThrow('both the banner link and its label');
    await expect(
      validateCampaignPlacementAppearance(tx, 'COUNTDOWN', {
        display: { ctaLabel: 'دیدن مجموعه', ctaPath: '//example.test/products' },
      }),
    ).rejects.toThrow('public storefront path');
  });

  it('keeps placement overrides independent and requires artwork for the homepage slide', async () => {
    await expect(
      validateCampaignPlacementAppearance(tx, 'CATALOG', {
        display: { showText: false, showCta: false, textBackgroundOpacity: 0 },
      }),
    ).resolves.toMatchObject({
      display: { showText: false, showCta: false, textBackgroundOpacity: 0 },
    });
    await expect(
      validateCampaignPlacementAppearance(tx, 'CATEGORY', { display: { homePosition: 2 } }),
    ).rejects.toThrow('unavailable for this placement');
    await expect(
      validateCampaignPlacementAppearance(tx, 'HOME_HERO', { display: { homePosition: 2 } }),
    ).rejects.toThrow('Choose a desktop image');
  });

  it('rejects a gradient that crosses the text brightness', async () => {
    await expect(
      validateCampaignPlacementAppearance(tx, 'NAVIGATION', {
        textColor: '#757575',
        display: { backgroundColor: '#000000', gradientColor: '#ffffff' },
      }),
    ).rejects.toThrow('contrasts with the campaign placement');
  });
});
