'use client';

import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { FormField } from '@/components/ui/form-field';
import { Select } from '@/components/ui/select';
import { addCampaignSelection, useCampaignTaxonomy } from '@/lib/campaigns/campaign-selection';
import {
  salesOfferProductSelectionLimit,
  salesOfferScopeOptions,
  type SalesOfferScopeMode,
  type SalesOfferTarget,
} from '@/lib/campaigns/sales-offer-wizard';
import { CampaignProductSearch } from './campaign-product-search';
import { CampaignTaxonomyPicker } from './campaign-taxonomy-picker';

export function SalesOfferProductSelection({
  campaignId,
  target,
  scopeMode,
  productSlugs,
  categorySlugs,
  disabled,
  errorFor,
  setTarget,
  setScopeMode,
  setProductSlugs,
  setCategorySlugs,
}: {
  campaignId?: string;
  target: SalesOfferTarget;
  scopeMode: SalesOfferScopeMode | '';
  productSlugs: string[];
  categorySlugs: string[];
  disabled: boolean;
  errorFor: (field: string) => string | undefined;
  setTarget: (target: SalesOfferTarget) => void;
  setScopeMode: (scopeMode: SalesOfferScopeMode) => void;
  setProductSlugs: (slugs: string[]) => void;
  setCategorySlugs: (slugs: string[]) => void;
}) {
  const taxonomy = useCampaignTaxonomy(target === 'products' || target === 'categories');

  return (
    <div className="grid min-w-0 gap-4 sm:col-span-2 sm:grid-cols-2">
      <FormField id="campaign-target" label="محدودهٔ محصولات" error={errorFor('target')} required>
        {(control) => (
          <Select
            {...control}
            value={target}
            disabled={disabled}
            placeholder="محدوده را انتخاب کنید"
            onValueChange={(value) => {
              if (value === 'all' || value === 'products' || value === 'categories')
                setTarget(value);
            }}
            options={[
              { value: 'all', label: 'همهٔ محصولات' },
              { value: 'products', label: 'انتخاب دستی محصولات' },
              { value: 'categories', label: 'انتخاب دسته‌بندی‌ها' },
            ]}
          />
        )}
      </FormField>
      <FormField
        id="campaign-scopeMode"
        label="نوع دامنه"
        hint="دامنهٔ ثابت هنگام ذخیرهٔ قانون تخفیف ثبت می‌شود. دامنهٔ پویا با تغییر کاتالوگ به‌روز می‌شود."
        error={errorFor('scopeMode')}
        required
      >
        {(control) => (
          <Select
            {...control}
            value={scopeMode}
            disabled={disabled}
            placeholder="ثابت یا پویا را انتخاب کنید"
            onValueChange={(value) => {
              if (value === 'FIXED' || value === 'DYNAMIC') setScopeMode(value);
            }}
            options={salesOfferScopeOptions}
          />
        )}
      </FormField>
      {taxonomy.loading && (
        <p role="status" className="text-sm sm:col-span-2">
          در حال دریافت دسته‌ها و برندها…
        </p>
      )}
      {taxonomy.failed && (
        <div className="sm:col-span-2">
          <Alert tone="danger">
            دریافت دسته‌ها و برندها ممکن نشد.{' '}
            <Button size="sm" variant="outline" onClick={taxonomy.retry}>
              تلاش دوباره
            </Button>
          </Alert>
        </div>
      )}
      {target === 'products' && (
        <div className="min-w-0 sm:col-span-2">
          <CampaignProductSearch
            selected={productSlugs}
            taxonomy={taxonomy.data}
            campaignId={campaignId}
            max={salesOfferProductSelectionLimit}
            onSelect={(slug) =>
              setProductSlugs(
                addCampaignSelection(productSlugs, slug, salesOfferProductSelectionLimit),
              )
            }
            onSelectPage={(page) =>
              setProductSlugs([...productSlugs, ...page.map(({ slug }) => slug)])
            }
            onRemove={(slug) => setProductSlugs(productSlugs.filter((item) => item !== slug))}
            disabled={disabled}
            initiallyOpen
          />
        </div>
      )}
      {target === 'categories' && (
        <div className="min-w-0 sm:col-span-2">
          <CampaignTaxonomyPicker
            taxonomy={taxonomy.data ?? { categories: [], brands: [] }}
            kind="categories"
            selected={categorySlugs}
            onChange={setCategorySlugs}
            max={50}
            disabled={disabled}
            categoryMode="direct"
            campaignId={campaignId}
          />
        </div>
      )}
    </div>
  );
}
