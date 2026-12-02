import { referralCodeFromHash, referralCodePattern, referralPath } from './presentation';

export function referralInviteUrl(code: string, origin: string) {
  const link = new URL('/', origin);
  link.searchParams.set('ref', code);
  return link.href;
}

export function referralInviteText(code: string, link: string) {
  return [
    'سلام! دوست داشتم گالری نقره حمیدیان رو بهت معرفی کنم. امیدوارم از دیدن مجموعه‌هاش لذت ببری.',
    `کد دعوت من: ${code}`,
    'لینک دعوت:',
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
    url.username ||
    url.password
  ) {
    return null;
  }
  if (url.pathname === '/' && !url.hash) {
    const code = url.searchParams.get('ref');
    return code && referralCodePattern.test(code) && url.search === `?ref=${code}` ? code : null;
  }
  if (url.pathname !== referralPath || url.search) return null;
  const code = referralCodeFromHash(url.hash);
  return code && url.hash === `#code=${code}` ? code : null;
}
