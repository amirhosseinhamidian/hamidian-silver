import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../infrastructure/database/database.module';
import { PromotionsModule } from '../promotions/promotions.module';
import { CatalogCreationMaintenance } from './catalog-creation-maintenance';
import { CatalogController } from './catalog.controller';
import { CatalogAttributesController } from './catalog-attributes.controller';
import { CatalogAttributesService } from './catalog-attributes.service';
import { CatalogCategoriesService } from './catalog-categories.service';
import { CatalogMediaService } from './catalog-media.service';
import { CatalogMerchandisingController } from './catalog-merchandising.controller';
import { CatalogMerchandisingService } from './catalog-merchandising.service';
import { CatalogReferencesService } from './catalog-references.service';
import { CatalogService } from './catalog.service';
import { CatalogVariantsService } from './catalog-variants.service';
import { LocalMediaStorageService } from './local-media-storage.service';
import { PublicMediaUrlService } from './public-media-url.service';
import { ProductImageUploadsService } from './product-image-uploads.service';
import { ProductFormTemplatesController } from './product-form-templates.controller';
import { ProductFormTemplatesService } from './product-form-templates.service';
import { ProductFormDraftsController } from './product-form-drafts.controller';
import { ProductFormDraftsService } from './product-form-drafts.service';
import { ProductStorefrontPreviewController } from './product-storefront-preview.controller';

import { ProductComplementsController } from './product-complements.controller';
import { ProductComplementRulesService } from './product-complement-rules.service';

@Module({
  imports: [DatabaseModule, PromotionsModule],
  controllers: [
    CatalogController,
    CatalogAttributesController,
    CatalogMerchandisingController,
    ProductFormTemplatesController,
    ProductFormDraftsController,
    ProductStorefrontPreviewController,
    ProductComplementsController,
  ],
  providers: [
    CatalogService,
    CatalogCreationMaintenance,
    ProductComplementRulesService,
    CatalogAttributesService,
    CatalogCategoriesService,
    CatalogMediaService,
    CatalogMerchandisingService,
    CatalogReferencesService,
    CatalogVariantsService,
    LocalMediaStorageService,
    ProductImageUploadsService,
    ProductFormTemplatesService,
    ProductFormDraftsService,
    PublicMediaUrlService,
  ],
  exports: [CatalogMediaService, CatalogService, ProductImageUploadsService, PublicMediaUrlService],
})
export class CatalogModule {}
