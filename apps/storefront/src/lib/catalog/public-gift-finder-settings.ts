import 'server-only';

import { cache } from 'react';
import { createServerApiClient } from '@/lib/api/server-client';
import type { ManagedGiftFinder } from './gift-finder';

export const getManagedGiftFinder = cache(
  async (signal?: AbortSignal): Promise<ManagedGiftFinder | null> => {
    const apiOrigin = process.env.HAMIDIAN_API_ORIGIN;
    if (!apiOrigin) throw new Error('Gift finder API origin is required.');
    const result = await createServerApiClient({ apiOrigin }).GET(
      '/api/v1/site-settings/public/gift-finder',
      {
        cache: 'no-store',
        signal,
      },
    );
    // A rolling deployment can still serve the legacy Facet contract.
    if (result.response.status === 404) return null;
    if (!result.response.ok || !result.data) throw new Error('Gift finder settings unavailable.');
    return result.data;
  },
);
