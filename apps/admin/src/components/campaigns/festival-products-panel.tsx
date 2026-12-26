'use client';

import { Fragment, useId, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button, ButtonLink } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { TableScrollRegion } from '@/components/ui/data-table';
import { Input } from '@/components/ui/form-control';
import { FormField } from '@/components/ui/form-field';
import { Select } from '@/components/ui/select';
import {
  type CampaignProductOption,
  type CampaignProductOptions,
  useCampaignSelection,
} from '@/lib/campaigns/campaign-selection';
import { formatAdminInteger, formatAdminToman } from '@/lib/presentation/formatters';

const cell = 'px-3 py-2 text-start align-top';
const stockOptions = [
  { value: '', label: 'همهٔ وضعیت‌های موجودی' },
  { value: 'in-stock', label: 'موجود' },
  { value: 'out-of-stock', label: 'ناموجود' },
];

function ProductVariants({
  endpoint,
  product,
}: {
  endpoint: string;
  product: CampaignProductOption;
}) {
  const [page, setPage] = useState(1);
  const query = new URLSearchParams({ selected: product.slug, variantPage: String(page) });
  const { data, failed, loading, retry } = useCampaignSelection<CampaignProductOptions>(
    `${endpoint}&${query}`,
  );
  const item = data?.items[0];
  const variants = item?.variantPreview ?? [];
  return (
    <div className="space-y-2 py-1">
      {loading && <p role="status">در حال دریافت واریانت‌ها…</p>}
      {failed && (
        <Alert
          tone="danger"
          action={
            <Button size="sm" onClick={retry}>
              تلاش دوباره
            </Button>
          }
        >
          دریافت واریانت‌ها ممکن نشد.
        </Alert>
      )}
      {data &&
        (variants.length ? (
          <ul className="flex flex-wrap gap-x-6 gap-y-2" aria-label={`واریانت‌های ${product.name}`}>
            {variants.map(({ sku, name }) => (
              <li key={sku}>
                {name && <>{name} · </>}
                <bdi>{sku}</bdi>
              </li>
            ))}
          </ul>
        ) : (
          <p role="status">واریانتی در این صفحه وجود ندارد.</p>
        ))}
      {(page > 1 || data?.hasMore) && (
        <div className="flex flex-wrap gap-2" aria-label="صفحات واریانت‌های محصول">
          <Button
            size="sm"
            variant="outline"
            disabled={loading || page === 1}
            onClick={() => setPage(page - 1)}
          >
            واریانت‌های قبلی
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={!data?.hasMore}
            onClick={() => setPage(page + 1)}
          >
            واریانت‌های بعدی
          </Button>
        </div>
      )}
    </div>
  );
}

export function FestivalProductsPanel({
  campaignId,
  quotaHref,
}: {
  campaignId: string;
  quotaHref: string;
}) {
  const id = useId();
  const [search, setSearch] = useState('');
  const [stock, setStock] = useState('');
  const [page, setPage] = useState(1);
  const [expanded, setExpanded] = useState<string>();
  const endpoint = `/api/campaigns/product-options?${new URLSearchParams({
    campaignId,
    scope: 'festival-members',
  })}`;
  const q = search.trim();
  const params = new URLSearchParams({
    page: String(page),
    ...(q.length >= 2 ? { q } : {}),
    ...(stock ? { stock } : {}),
  });
  const { data, failed, loading, retry } = useCampaignSelection<CampaignProductOptions>(
    `${endpoint}&${params}`,
    250,
  );
  function resetPage() {
    setPage(1);
    setExpanded(undefined);
  }
  return (
    <Card
      title="محصولات عضو جشنواره"
      action={
        <ButtonLink href={quotaHref} variant="outline" size="sm">
          مدیریت سهمیه و فروش دستی
        </ButtonLink>
      }
    >
      <div className="mb-4 grid gap-3 sm:grid-cols-2">
        <FormField id={`${id}-search`} label="جست‌وجوی نام، نشانی یا کد کالا" hint="حداقل دو نویسه">
          {(control) => (
            <Input
              {...control}
              type="search"
              maxLength={96}
              value={search}
              onChange={(event) => {
                setSearch(event.currentTarget.value);
                resetPage();
              }}
            />
          )}
        </FormField>
        <FormField id={`${id}-stock`} label="موجودی قابل فروش">
          {(control) => (
            <Select
              {...control}
              options={stockOptions}
              value={stock}
              onValueChange={(value) => {
                setStock(value);
                resetPage();
              }}
            />
          )}
        </FormField>
      </div>
      {loading && (
        <p className="text-sm" role="status">
          در حال دریافت محصولات…
        </p>
      )}
      {failed && (
        <Alert
          tone="danger"
          action={
            <Button size="sm" onClick={retry}>
              تلاش دوباره
            </Button>
          }
        >
          دریافت محصولات جشنواره ممکن نشد.
        </Alert>
      )}
      {data &&
        (data.items.length ? (
          <TableScrollRegion label="جدول محصولات جشنواره">
            <table className="w-full min-w-[35rem] text-sm">
              <caption className="sr-only">محصولات عضو جشنواره</caption>
              <thead>
                <tr>
                  {['محصول', 'دسته', 'قیمت عادی', 'موجودی قابل فروش', 'واریانت‌ها'].map((label) => (
                    <th key={label} scope="col" className={cell}>
                      {label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--admin-color-border)]">
                {data.items.map((product) => {
                  const open = expanded === product.id;
                  const panelId = `${id}-${product.id}`;
                  return (
                    <Fragment key={product.id}>
                      <tr>
                        <th scope="row" className={cell}>
                          {product.name}
                        </th>
                        <td className={cell}>{product.categories.join('، ') || '—'}</td>
                        <td className={cell}>
                          {product.defaultPriceToman === null
                            ? '—'
                            : formatAdminToman(product.defaultPriceToman)}
                        </td>
                        <td className={cell}>{formatAdminInteger(product.availableQuantity)}</td>
                        <td className={cell}>
                          {product.variantCount ? (
                            <Button
                              size="sm"
                              variant="outline"
                              aria-expanded={open}
                              aria-controls={open ? panelId : undefined}
                              aria-label={`واریانت‌های ${product.name}`}
                              onClick={() => setExpanded(open ? undefined : product.id)}
                            >
                              {formatAdminInteger(product.variantCount)} واریانت
                            </Button>
                          ) : (
                            '—'
                          )}
                        </td>
                      </tr>
                      {open && (
                        <tr>
                          <td colSpan={5} id={panelId} className={cell}>
                            <ProductVariants endpoint={endpoint} product={product} />
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </TableScrollRegion>
        ) : (
          <p className="text-sm" role="status">
            محصولی با این فیلترها در جشنواره پیدا نشد.
          </p>
        ))}
      {(page > 1 || data?.hasMore) && (
        <div className="mt-4 flex flex-wrap items-center gap-2" aria-label="صفحات محصولات جشنواره">
          <Button
            size="sm"
            variant="outline"
            disabled={loading || page === 1}
            onClick={() => {
              setExpanded(undefined);
              setPage(page - 1);
            }}
          >
            صفحهٔ قبل
          </Button>
          <span className="text-sm">صفحهٔ {formatAdminInteger(page)}</span>
          <Button
            size="sm"
            variant="outline"
            disabled={!data?.hasMore}
            onClick={() => {
              setExpanded(undefined);
              setPage(page + 1);
            }}
          >
            صفحهٔ بعد
          </Button>
        </div>
      )}
    </Card>
  );
}
