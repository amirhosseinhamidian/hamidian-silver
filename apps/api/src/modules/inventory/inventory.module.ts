import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../infrastructure/database/database.module';
import { CatalogModule } from '../catalog/catalog.module';
import { DedicatedInventoryController } from './dedicated-inventory.controller';
import { DedicatedInventoryService } from './dedicated-inventory.service';
import { InventoryController } from './inventory.controller';
import { InventoryService } from './inventory.service';

@Module({
  imports: [DatabaseModule, CatalogModule],
  controllers: [InventoryController, DedicatedInventoryController],
  providers: [InventoryService, DedicatedInventoryService],
})
export class InventoryModule {}
