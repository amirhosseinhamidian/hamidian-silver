'use client';

import { useEffect, useState } from 'react';
import { requestFinanceResource } from '@/lib/finance/resource-client';

export function useFinanceResource<T>(path: string | null, revision = 0) {
  const [resource, setResource] = useState<{ key: string; value?: T; error?: string }>();
  const key = path === null ? null : `${revision}:${path}`;
  useEffect(() => {
    if (path === null || key === null) return;
    const controller = new AbortController();
    void requestFinanceResource<T>(path, { signal: controller.signal }).then(
      (value) => {
        if (!controller.signal.aborted) setResource({ key, value });
      },
      (error: unknown) => {
        if (!controller.signal.aborted)
          setResource({
            key,
            error: error instanceof Error ? error.message : 'خواندن اطلاعات مالی انجام نشد.',
          });
      },
    );
    return () => controller.abort();
  }, [key, path]);
  return {
    value: resource?.key === key ? resource?.value : undefined,
    error: resource?.key === key ? resource?.error : undefined,
    loading: key !== null && resource?.key !== key,
  };
}
