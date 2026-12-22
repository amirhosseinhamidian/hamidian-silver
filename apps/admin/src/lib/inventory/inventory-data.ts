import 'server-only';

import { cookies } from 'next/headers';

import { isSofAdminNavigationEnabled } from '@/lib/navigation/sof-admin-navigation';
import type { AdminPermission } from '@/lib/auth/access-control';
import { SESSION_COOKIE_NAME } from '@/lib/auth/session-cookie';
import { requestAdminCatalog, readJsonResponse } from '@/lib/catalog/catalog-api';
import {
  parseInventoryCatalog,
  parseWarehouses,
  type AdminInventoryItem,
  type AdminWarehouse,
} from '@/lib/inventory/inventory-model';

export type InventoryManagementData = Readonly<{
  warehouses: readonly AdminWarehouse[];
  items: readonly AdminInventoryItem[];
  selectedWarehouseId: string | null;
  warehousesFailed: boolean;
  itemsFailed: boolean;
}>;

export async function loadInventoryWarehouses(
  token?: string,
): Promise<readonly AdminWarehouse[] | null> {
  const sessionToken = token ?? (await cookies()).get(SESSION_COOKIE_NAME)?.value;
  if (!sessionToken) throw new Error('Authenticated admin session is required.');
  try {
    const response = await requestAdminCatalog('/api/v1/inventory/warehouses', sessionToken);
    return response.ok ? parseWarehouses(await readJsonResponse(response)) : null;
  } catch {
    return null;
  }
}

export async function loadProductInventoryAccess(permissions: readonly AdminPermission[]) {
  if (!permissions.includes('inventory.read')) return undefined;
  return {
    warehouses: await loadInventoryWarehouses(),
    canWrite: permissions.includes('inventory.write'),
    dedicatedEnabled: isSofAdminNavigationEnabled(),
  };
}

export async function loadInventoryManagement(
  requestedWarehouseId?: string,
): Promise<InventoryManagementData> {
  const token = (await cookies()).get(SESSION_COOKIE_NAME)?.value;
  if (!token) throw new Error('Authenticated admin session is required.');

  try {
    const warehouses = await loadInventoryWarehouses(token);
    if (!warehouses) {
      return {
        warehouses: [],
        items: [],
        selectedWarehouseId: null,
        warehousesFailed: true,
        itemsFailed: false,
      };
    }

    const selected =
      warehouses.find((warehouse) => warehouse.id === requestedWarehouseId) ??
      warehouses.find((warehouse) => warehouse.isDefault) ??
      warehouses[0];
    if (!selected) {
      return {
        warehouses,
        items: [],
        selectedWarehouseId: null,
        warehousesFailed: false,
        itemsFailed: false,
      };
    }

    const items = await requestAdminCatalog(
      `/api/v1/inventory/stock/catalog?warehouseId=${encodeURIComponent(selected.id)}`,
      token,
    )
      .then(async (catalogResponse) =>
        catalogResponse.ok ? parseInventoryCatalog(await readJsonResponse(catalogResponse)) : null,
      )
      .catch(() => null);
    return {
      warehouses,
      items: items ?? [],
      selectedWarehouseId: selected.id,
      warehousesFailed: false,
      itemsFailed: items === null,
    };
  } catch {
    return {
      warehouses: [],
      items: [],
      selectedWarehouseId: null,
      warehousesFailed: true,
      itemsFailed: false,
    };
  }
}
