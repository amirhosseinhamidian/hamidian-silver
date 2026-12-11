import type { Prisma } from '../../generated/prisma/client';

export const saatYekSourceIdentity = {
  hostname: 'saatyek.com',
  adapterKey: 'saatyek-watch',
} as const;

export const activeSupplierSourceWhere = {
  isActive: true,
  deletedAt: null,
  supplier: { isActive: true, deletedAt: null },
} satisfies Prisma.SupplierSourceWhereInput;

export const supplierSourceLifecycleSelect = {
  hostname: true,
  adapterKey: true,
  isActive: true,
  deletedAt: true,
  supplier: { select: { isActive: true, deletedAt: true } },
} satisfies Prisma.SupplierSourceSelect;

export function isSaatYekSource(source: { hostname: string; adapterKey: string | null }) {
  const hostname = source.hostname.toLowerCase().replace(/\.+$/, '');
  return (
    hostname === saatYekSourceIdentity.hostname ||
    hostname.endsWith(`.${saatYekSourceIdentity.hostname}`) ||
    source.adapterKey?.toLowerCase() === saatYekSourceIdentity.adapterKey
  );
}

export function isActiveSupplierSource(
  source: Prisma.SupplierSourceGetPayload<{ select: typeof supplierSourceLifecycleSelect }>,
) {
  return (
    source.isActive && !source.deletedAt && source.supplier.isActive && !source.supplier.deletedAt
  );
}
