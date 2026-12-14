import type { components } from '@hamidian/contracts';

import { GiftFinderSettingsView } from '@/components/gift-finder/gift-finder-settings-view';
import { Alert } from '@/components/ui/alert';
import { requireAdminSession } from '@/lib/auth/session';
import { loadAttributeDefinitions } from '@/lib/catalog/catalog-data';
import { readSiteSettingsJson } from '@/lib/site-settings/site-settings-bff';

export const dynamic = 'force-dynamic';

export default async function GiftFinderSettingsPage() {
  const user = await requireAdminSession({
    permissions: ['settings.read'],
    returnTo: '/gift-finder',
  });
  const canAssign =
    user.permissions.includes('catalog.read') && user.permissions.includes('catalog.write');
  const [response, definitions] = await Promise.all([
    readSiteSettingsJson('/api/v1/site-settings/gift-finder'),
    canAssign ? loadAttributeDefinitions() : null,
  ]);

  return (
    <section
      aria-labelledby="gift-finder-settings-heading"
      className="admin-container space-y-5 py-6 sm:py-8 lg:py-10"
    >
      <h1 id="gift-finder-settings-heading" className="text-2xl font-black sm:text-3xl">
        راهنمای انتخاب هدیه
      </h1>
      {response.ok ? (
        <GiftFinderSettingsView
          initial={(await response.json()) as components['schemas']['AdminGiftFinderSettingsDto']}
          canWrite={user.permissions.includes('settings.write')}
          canAssign={canAssign}
          canReadPerformance={user.permissions.includes('finance.read')}
          definitions={definitions?.data ?? []}
        />
      ) : (
        <Alert role="alert" tone="danger">
          بارگذاری تنظیمات راهنمای هدیه انجام نشد.
        </Alert>
      )}
    </section>
  );
}
