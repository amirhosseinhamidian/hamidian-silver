import type { Prisma } from '../../generated/prisma/client';

export const productGalleryOrder = [
  { isPrimary: 'desc' },
  { sortOrder: 'asc' },
  { mediaId: 'asc' },
] satisfies Prisma.ProductMediaOrderByWithRelationInput[];
