import { Module } from '@nestjs/common';

import { DatabaseModule } from '../../infrastructure/database/database.module';
import { CatalogModule } from '../catalog/catalog.module';
import { SiteSettingsController } from './site-settings.controller';
import { HomepageService } from './homepage.service';
import { SiteSettingsService } from './site-settings.service';
import { ContentPagesService } from './content-pages.service';
import { GiftFinderSettingsService } from './gift-finder-settings.service';
import { GuideModule } from '../guide/guide.module';
import { AuditModule } from '../audit/audit.module';
import { StoreMaintenanceController } from './store-maintenance.controller';
import { StoreMaintenanceService } from './store-maintenance.service';

@Module({
  imports: [DatabaseModule, CatalogModule, GuideModule, AuditModule],
  controllers: [SiteSettingsController, StoreMaintenanceController],
  providers: [
    ContentPagesService,
    HomepageService,
    SiteSettingsService,
    GiftFinderSettingsService,
    StoreMaintenanceService,
  ],
  exports: [ContentPagesService, HomepageService, SiteSettingsService, StoreMaintenanceService],
})
export class SiteSettingsModule {}
