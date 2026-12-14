import { IsOptional, IsUUID } from 'class-validator';

export class InventoryCatalogQueryDto {
  @IsUUID('4')
  warehouseId!: string;

  @IsOptional()
  @IsUUID('4')
  productId?: string;
}
