import type { Prisma } from '../../generated/prisma/client';

export const ORDER_ITEM_PRODUCT_PRESENTATION_SELECT = {
  slug: true,
  status: true,
  deletedAt: true,
  media: {
    where: {
      media: {
        deletedAt: null,
      },
    },
    orderBy: [{ isPrimary: 'desc' as const }, { sortOrder: 'asc' as const }],
    take: 1,
    select: {
      altText: true,
      media: {
        select: {
          storageKey: true,
          mimeType: true,
          altText: true,
          width: true,
          height: true,
        },
      },
    },
  },
} satisfies Prisma.ProductSelect;
