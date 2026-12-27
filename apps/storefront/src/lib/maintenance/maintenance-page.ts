// Verified against the gallery's public SiteSettings. Keep this snapshot usable offline.
const channels = [
  {
    name: 'instagram',
    label: 'اینستاگرام گالری',
    url: 'https://www.instagram.com/silverhamidian/',
    icon: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <rect x="3" y="3" width="18" height="18" rx="5" stroke="currentColor" stroke-width="1.8"/>
      <circle cx="12" cy="12" r="4" stroke="currentColor" stroke-width="1.8"/>
      <circle cx="17.5" cy="6.8" r="1" fill="currentColor"/>
    </svg>`,
  },
  {
    name: 'telegram',
    label: 'تلگرام',
    url: 'https://t.me/silverhamidian',
    icon: `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M21.3 4.1 2.8 11.2c-1.3.5-1.3 1.2-.2 1.5l4.7 1.5 10.9-6.9c.5-.3.9-.1.6.2l-8.8 8-.4 4.5c.6 0 .8-.3 1.1-.6l2.2-2.1 4.6 3.4c.9.5 1.5.2 1.7-.9l3.1-14.5c.3-1.3-.5-1.7-1-1.2Z"/>
    </svg>`,
  },
  { name: 'bale', label: 'بله', url: 'https://ble.ir/hamidiansilver' },
] as const;

const appAssets = {
  css: '/maintenance/maintenance.css',
  logo: '/brand/hamidian-signature.png',
  bale: '/icons/social/bale.svg',
};

function escapeHtml(text: string) {
  return text.replace(
    /[&<>"']/g,
    (char) =>
      ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;',
      })[char] ?? char,
  );
}

export function renderMaintenancePage({
  title = 'به‌زودی بازمی‌گردیم',
  message,
  contactPhone,
  returnTime,
  assets = appAssets,
}: {
  title?: string;
  message?: string | null;
  contactPhone?: string | null;
  returnTime?: string;
  assets?: typeof appAssets;
} = {}) {
  const phone =
    contactPhone && /^\+?[0-9]{7,15}$/.test(contactPhone)
      ? `<p class="phone">تماس با گالری <a dir="ltr" href="tel:${contactPhone}">${contactPhone}</a></p>`
      : '';
  const socialLinks = channels
    .map(
      (channel) => `
        <li><a class="contact-link ${channel.name}" href="${channel.url}" target="_blank" rel="noopener noreferrer">
          <span class="social-icon">${'icon' in channel ? channel.icon : `<img alt="" src="${escapeHtml(assets.bale)}" width="18" height="18">`}</span>
          ${channel.label}
        </a></li>`,
    )
    .join('');

  return `<!doctype html>
<html lang="fa" dir="rtl">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="robots" content="noindex, nofollow">
    <title>${escapeHtml(title)} | گالری نقره حمیدیان</title>
    <link rel="stylesheet" href="${escapeHtml(assets.css)}">
  </head>
  <body>
    <main>
      <header class="brand">
        <img src="${escapeHtml(assets.logo)}" width="1090" height="526" alt="">
        <p>گالری نقره حمیدیان</p>
      </header>
      <div class="card">
        <span class="maintenance-icon">
          <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"
            stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.8-3.8a6 6 0 0 1-7.9 7.9L6.7 20.3a2.1 2.1 0 1 1-3-3l6.9-6.9a6 6 0 0 1 7.9-7.9z"/>
          </svg>
        </span>
        <h1>${escapeHtml(title)}</h1>
        <p class="message">${escapeHtml(message || 'در حال به‌روزرسانی فروشگاه هستیم تا تجربهٔ خرید بهتری برای شما فراهم کنیم.')}</p>
        <p class="thanks">از شکیبایی و همراهی شما سپاسگزاریم.</p>
        ${returnTime ? `<p class="return-time">زمان تقریبی بازگشت <time>${escapeHtml(returnTime)}</time></p>` : ''}
        <section class="contact" aria-labelledby="contact-title">
          <h2 id="contact-title">در این مدت از طریق راه‌های زیر با ما در ارتباط باشید.</h2>
          <ul class="contact-links" role="list">${socialLinks}
          </ul>
          ${phone}
        </section>
      </div>
    </main>
  </body>
</html>
`;
}
