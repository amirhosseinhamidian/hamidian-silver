'use client';

import { Alert } from '@/components/ui/alert';
import { Button, ButtonLink } from '@/components/ui/button';
import { productStatusLabel } from '@/lib/catalog/catalog-model';
import {
  PRODUCT_SLUG_CONFLICT,
  PRODUCT_SOURCE_CONFLICT,
  type ProductIdentityResult,
} from '@/lib/catalog/product-identity';
import { toPersianDigits } from '@/lib/presentation/formatters';

export function ProductIdentityReview({
  result,
  reviewRequired,
  submitAction,
  onApprove,
}: {
  result: ProductIdentityResult | null;
  reviewRequired: boolean;
  submitAction?: string;
  onApprove: () => void;
}) {
  if (!result) {
    return (
      <Alert tone="info">بررسی شباهت در دسترس نبود. یکتایی هنگام ذخیره در سرور کنترل می‌شود.</Alert>
    );
  }
  const { similarProducts, slugConflict, supplierConflict, conflictingSkus } = result;
  const blocked = slugConflict || supplierConflict || conflictingSkus.length > 0;
  return (
    <div className="space-y-3">
      {blocked ? (
        <Alert tone="danger" title="تعارض شناسهٔ محصول">
          <ul className="space-y-1">
            {slugConflict ? <li>{PRODUCT_SLUG_CONFLICT}</li> : null}
            {supplierConflict ? <li>{PRODUCT_SOURCE_CONFLICT}</li> : null}
            {conflictingSkus.map((sku) => (
              <li key={sku}>
                SKU <bdi dir="ltr">{sku}</bdi> قبلاً ثبت شده است.
              </li>
            ))}
          </ul>
        </Alert>
      ) : null}
      {similarProducts.length ? (
        <Alert tone="warning" title="محصولات با نام مشابه">
          <div className="space-y-2">
            <p>اگر این محصول مستقل است، می‌توانید با همین نام ذخیره کنید.</p>
            <ul className="space-y-1">
              {similarProducts.map(({ id, name, status, exact, score }) => (
                <li key={id} className="flex flex-wrap items-center gap-x-2">
                  <ButtonLink
                    href={`/products/${id}/edit`}
                    target="_blank"
                    rel="noopener noreferrer"
                    size="sm"
                    variant="ghost"
                    className="px-0 underline"
                  >
                    {name}
                  </ButtonLink>
                  <span className="text-xs">
                    {productStatusLabel(status)} ·{' '}
                    {exact
                      ? 'نام یکسان پس از یکسان‌سازی'
                      : `شباهت نوشتاری ${toPersianDigits(String(score))}٪`}
                  </span>
                </li>
              ))}
            </ul>
            {reviewRequired && !blocked ? (
              <Button
                type="submit"
                size="sm"
                name="productAction"
                value={submitAction}
                onClick={onApprove}
              >
                ذخیره با همین نام
              </Button>
            ) : null}
          </div>
        </Alert>
      ) : null}
      {!blocked && !similarProducts.length ? (
        <Alert tone="success">نام مشابه یا شناسهٔ تکراری پیدا نشد.</Alert>
      ) : null}
    </div>
  );
}
