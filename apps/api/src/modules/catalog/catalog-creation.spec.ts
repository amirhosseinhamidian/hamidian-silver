import { jest } from '@jest/globals';
import type { PrismaService } from '../../infrastructure/database/prisma.service';
import { catalogCreation } from './catalog-creation';

it('retries a serialization failure reported directly by the adapter at commit', async () => {
  const conflict = new Error('transaction write conflict', {
    cause: { kind: 'TransactionWriteConflict', originalCode: '40001' },
  });
  conflict.name = 'DriverAdapterError';
  const response = { id: 'variant' };
  const transaction = jest
    .fn<PrismaService['$transaction']>()
    .mockRejectedValueOnce(conflict)
    .mockResolvedValueOnce(response);
  const prisma = { $transaction: transaction } as unknown as PrismaService;

  await expect(
    catalogCreation(
      prisma,
      {
        scope: 'product',
        input: {},
        skus: [undefined],
      },
      async () => response,
    ),
  ).resolves.toEqual(response);
  expect(transaction).toHaveBeenCalledTimes(2);
});
