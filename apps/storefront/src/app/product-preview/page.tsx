import type { Metadata } from 'next';
import { ProductPreviewBridge } from '@/components/catalog/product-preview-bridge';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'پیش‌نمایش خصوصی محصول',
  robots: { index: false, follow: false },
  alternates: { canonical: null },
};

export default async function ProductPreviewPage({
  searchParams,
}: {
  searchParams: Promise<{ frame?: string }>;
}) {
  const { frame } = await searchParams;
  const adminOrigin = new URL(
    process.env.ADMIN_APP_ORIGIN?.trim() ||
      (process.env.NODE_ENV === 'development'
        ? 'http://localhost:3002'
        : 'https://admin.hamidian.shop'),
  ).origin;

  return <ProductPreviewBridge frame={frame === '1'} adminOrigin={adminOrigin} />;
}
