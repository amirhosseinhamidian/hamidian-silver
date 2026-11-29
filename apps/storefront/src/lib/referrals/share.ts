import { referralCodeFromHash, referralLink, referralPath } from './presentation';

export function referralInviteUrl(code: string, origin: string) {
  return new URL(referralLink(code), origin).href;
}

export function referralInviteText(code: string, link: string) {
  return [
    'دعوت به باشگاه مشتریان گالری حمیدیان',
    'اگر هنوز خریدی نداشته‌اید، کد معرفی را پیش از اولین پرداخت قطعی ثبت کنید. شرایط پاداش در باشگاه مشتریان نمایش داده می‌شود.',
    `کد معرفی: ${code}`,
    link,
  ].join('\n');
}

export function readReferralQr(value: string, storefrontOrigin: string) {
  if (value.length > 512) return null;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (
    url.protocol !== 'https:' ||
    url.origin !== storefrontOrigin ||
    url.pathname !== referralPath ||
    url.username ||
    url.password ||
    url.search
  ) {
    return null;
  }
  const code = referralCodeFromHash(url.hash);
  return code && url.hash === `#code=${code}` ? code : null;
}
