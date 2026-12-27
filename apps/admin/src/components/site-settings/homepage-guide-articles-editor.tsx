'use client';

import { useEffect, useState } from 'react';
import { OrderedSiteSelection } from '@/components/site-settings/ordered-site-selection';
import { Alert } from '@/components/ui/alert';
import { Card } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/form-control';
import { FormField } from '@/components/ui/form-field';
import { Select } from '@/components/ui/select';
import {
  parseGuideArticleReferences,
  type HomepageGuideSection,
  type SiteSettingsReference,
} from '@/lib/site-settings/site-settings-model';

export function HomepageGuideArticlesEditor({
  value,
  disabled,
  onChange,
}: {
  value: HomepageGuideSection;
  disabled: boolean;
  onChange: (value: HomepageGuideSection) => void;
}) {
  const [query, setQuery] = useState('');
  const [matches, setMatches] = useState<readonly SiteSettingsReference[]>([]);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const manual = value.enabled && value.mode === 'MANUAL';

  useEffect(() => {
    if (!manual) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setState('loading');
      try {
        const response = await fetch(
          `/api/site-settings/homepage/articles?${new URLSearchParams({ q: query.trim() })}`,
          {
            signal: controller.signal,
            cache: 'no-store',
          },
        );
        if (!response.ok) throw new Error();
        const result = (await response.json()) as { items: unknown };
        if (controller.signal.aborted) return;
        setMatches(parseGuideArticleReferences(result.items));
        setState('ready');
      } catch {
        if (controller.signal.aborted) return;
        setMatches([]);
        setState('error');
      }
    }, 250);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [manual, query]);

  const options = [
    ...new Map([...value.selectedArticles, ...matches].map((item) => [item.id, item])).values(),
  ];

  return (
    <Card title="دانستنی‌های صفحهٔ اصلی">
      <div className="space-y-4">
        <Checkbox
          id="homepage-guide-enabled"
          label="نمایش دانستنی‌ها"
          checked={value.enabled}
          disabled={disabled}
          onChange={(event) => onChange({ ...value, enabled: event.currentTarget.checked })}
        />
        {value.enabled && (
          <FormField id="homepage-guide-mode" label="شیوهٔ انتخاب مقاله‌ها">
            {(control) => (
              <Select
                {...control}
                value={value.mode}
                disabled={disabled}
                options={[
                  { value: 'LATEST', label: 'سه مقالهٔ آخر منتشرشده' },
                  { value: 'MANUAL', label: 'انتخاب دستی و ترتیب نمایش' },
                ]}
                onValueChange={(mode) =>
                  onChange({ ...value, mode: mode === 'MANUAL' ? 'MANUAL' : 'LATEST' })
                }
              />
            )}
          </FormField>
        )}
        {manual && (
          <>
            <FormField id="homepage-guide-search" label="جست‌وجوی مقالهٔ منتشرشده">
              {(control) => (
                <Input
                  {...control}
                  value={query}
                  maxLength={120}
                  disabled={disabled}
                  onChange={(event) => {
                    setQuery(event.target.value);
                    setMatches([]);
                    setState('loading');
                  }}
                />
              )}
            </FormField>
            {state === 'loading' && (
              <p role="status" className="text-sm">
                در حال دریافت مقاله‌ها…
              </p>
            )}
            {state === 'ready' && !matches.length && (
              <p role="status" className="text-sm">
                مقاله‌ای پیدا نشد.
              </p>
            )}
            {state === 'error' && (
              <Alert tone="danger">
                دریافت مقاله‌ها انجام نشد. عبارت جست‌وجو را تغییر دهید و دوباره تلاش کنید.
              </Alert>
            )}
            <OrderedSiteSelection
              label="مقاله‌های منتخب"
              description="حداکثر سه مقاله به ترتیب نمایش."
              options={options}
              selectedIds={value.articleIds}
              max={3}
              disabled={disabled}
              onChange={(articleIds) =>
                onChange({
                  ...value,
                  articleIds,
                  selectedArticles: options.filter((item) => articleIds.includes(item.id)),
                })
              }
            />
          </>
        )}
      </div>
    </Card>
  );
}
