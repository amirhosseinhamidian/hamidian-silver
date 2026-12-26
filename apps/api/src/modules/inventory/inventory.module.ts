import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../infrastructure/database/database.module';
import { CatalogModule } from '../catalog/catalog.module';
import { DedicatedInventoryController } from './dedicated-inventory.controller';
import { DedicatedInventoryReportController } from './dedicated-inventory-report.controller';
import { DedicatedInventoryReportService } from './dedicated-inventory-report.service';
import { DedicatedInventoryService } from './dedicated-inventory.service';
import { InventoryController } from './inventory.controller';
import { InventoryService } from './inventory.service';

@Module({
  imports: [DatabaseModule, CatalogModule],
  controllers: [
    InventoryController,
    DedicatedInventoryController,
    DedicatedInventoryReportController,
  ],
  providers: [InventoryService, DedicatedInventoryService, DedicatedInventoryReportService],
})
export class InventoryModule {}
