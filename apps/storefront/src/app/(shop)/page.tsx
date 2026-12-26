import type { Metadata } from 'next';
import { cookies } from 'next/headers';

import { CartRecoveryPanel } from '@/components/cart/cart-recovery-panel';
import { ReferralLanding } from '@/components/home/referral-landing';
import { StorefrontHome } from '@/components/home/storefront-home';
import { SESSION_COOKIE_NAME } from '@/lib/auth/session-cookie';
import { JsonLd } from '@/components/seo/json-ld';
import { getPublicHomepage } from '@/lib/home/public-homepage';
import { getPublicCampaignPlacement } from '@/lib/campaigns/public-campaigns';
import { referralCodePattern } from '@/lib/referrals/presentation';
import { HOME_SEO } from '@/lib/seo/content-copy';
import { buildStorefrontPageMetadata } from '@/lib/seo/metadata';
import {
  buildOrganizationStructuredData,
  buildWebSiteStructuredData,
} from '@/lib/seo/structured-data';
import { getPublicShippingOptionsForSeo } from '@/lib/shipping/public-shipping-pricing';
import { getPublicSiteSettings } from '@/lib/site-settings/public-site-settings';

export const dynamic = 'force-dynamic';

type HomePageProps = { searchParams: Promise<{ ref?: string | string[] }> };

export async function generateMetadata({ searchParams }: HomePageProps): Promise<Metadata> {
  const [settings, { ref }] = await Promise.all([getPublicSiteSettings(), searchParams]);
  return buildStorefrontPageMetadata(settings, {
    pathname: '/',
    title: settings.seoHomeTitle?.trim() || HOME_SEO.title,
    description: settings.seoHomeDescription?.trim() || HOME_SEO.description,
    seoOgMedia: settings.seoHomeOgMedia,
    seoNoIndex: ref !== undefined,
    absoluteTitle: true,
  });
}

export default async function StorefrontHomePage({ searchParams }: HomePageProps) {
  const [homepage, festivalSlide, settings, shippingOptions, cookieStore, { ref }] =
    await Promise.all([
      getPublicHomepage(),
      getPublicCampaignPlacement('HOME_HERO'),
      getPublicSiteSettings(),
      getPublicShippingOptionsForSeo(),
      cookies(),
      searchParams,
    ]);

  return (
    <>
      <JsonLd data={buildOrganizationStructuredData(settings, shippingOptions)} />
      <JsonLd data={buildWebSiteStructuredData(settings)} />
      {typeof ref === 'string' && referralCodePattern.test(ref) && (
        <ReferralLanding key={ref} code={ref} />
      )}
      {cookieStore.has(SESSION_COOKIE_NAME) && (
        <div className="sf-container">
          <CartRecoveryPanel />
        </div>
      )}
      <StorefrontHome homepage={homepage} festivalSlide={festivalSlide} />
    </>
  );
}
