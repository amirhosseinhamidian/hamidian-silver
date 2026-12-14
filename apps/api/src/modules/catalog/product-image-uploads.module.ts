import { Module } from '@nestjs/common';
import { SupplierImportsModule } from '../supplier-imports/supplier-imports.module';
import { CatalogModule } from './catalog.module';
import { ProductImageUploadsController } from './product-image-uploads.controller';

@Module({
  imports: [CatalogModule, SupplierImportsModule],
  controllers: [ProductImageUploadsController],
})
export class ProductImageUploadsModule {}
