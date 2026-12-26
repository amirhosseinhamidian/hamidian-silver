import 'server-only';

import { cookies } from 'next/headers';

import { SESSION_COOKIE_NAME } from '@/lib/auth/session-cookie';
import { requestAdminCatalog, readJsonResponse } from '@/lib/catalog/catalog-api';
import {
  parseSupplierCatalog,
  parseSupplier,
  parseProductSupplier,
  type AdminSupplierCatalog,
} from '@/lib/suppliers/suppliers-model';

export type SupplierManagementData = Readonly<{
  data: AdminSupplierCatalog | null;
  failed: boolean;
}>;

export async function loadSupplierManagement(): Promise<SupplierManagementData> {
  const token = (await cookies()).get(SESSION_COOKIE_NAME)?.value;
  if (!token) throw new Error('Authenticated admin session is required.');
  try {
    const response = await requestAdminCatalog('/api/v1/pricing/suppliers/catalog', token);
    if (!response.ok) return { data: null, failed: true };
    const data = parseSupplierCatalog(await readJsonResponse(response));
    return { data, failed: data === null };
  } catch {
    return { data: null, failed: true };
  }
}

export async function loadProductSourcing(productId?: string) {
  const token = (await cookies()).get(SESSION_COOKIE_NAME)?.value;
  if (!token) throw new Error('Authenticated admin session is required.');
  try {
    const [list, product] = await Promise.all([
      requestAdminCatalog('/api/v1/pricing/suppliers', token),
      productId ? requestAdminCatalog(`/api/v1/pricing/products/${productId}`, token) : undefined,
    ]);
    if (!list.ok || (product && !product.ok)) return null;
    const rawList: unknown = await readJsonResponse(list);
    const rawProduct = product
      ? ((await readJsonResponse(product)) as {
          suppliers?: unknown[];
          supplierPreparationDays?: number | null;
        })
      : undefined;
    if (!Array.isArray(rawList) || (product && !Array.isArray(rawProduct?.suppliers))) return null;
    const suppliers = rawList.map(parseSupplier);
    const links = (rawProduct?.suppliers ?? []).map(parseProductSupplier);
    if (suppliers.some((supplier) => supplier === null) || links.some((link) => link === null)) {
      return null;
    }
    return {
      suppliers: suppliers.filter((supplier) => supplier !== null),
      links: links.filter((link) => link !== null),
      preparationDays: rawProduct?.supplierPreparationDays ?? null,
    };
  } catch {
    return null;
  }
}
