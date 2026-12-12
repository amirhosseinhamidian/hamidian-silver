import { Injectable } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { PrismaService } from '../../infrastructure/database/prisma.service';

@Injectable()
export class CatalogCreationMaintenance {
  constructor(private readonly prisma: PrismaService) {}

  @Cron('0 4 * * *', {
    name: 'catalog-creation-expired-receipts',
    timeZone: 'Asia/Tehran',
    waitForCompletion: true,
  })
  async pruneExpiredReceipts() {
    await this.prisma.$executeRaw`
      DELETE FROM "catalog_creation_receipts"
      WHERE ("actorId", "scope", "key") IN (
        SELECT "actorId", "scope", "key"
        FROM "catalog_creation_receipts"
        WHERE "expiresAt" <= NOW()
        ORDER BY "expiresAt"
        LIMIT 1000
      )
    `;
  }
}
