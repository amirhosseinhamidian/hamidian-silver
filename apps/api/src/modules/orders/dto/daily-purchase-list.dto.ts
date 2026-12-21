import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString, Matches, MaxLength } from 'class-validator';

export const purchaseWindows = ['day', 'before', 'unplanned'] as const;

export class DailyPurchaseQueryDto {
  @ApiPropertyOptional({ format: 'date' })
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  day?: string;

  @ApiPropertyOptional({ enum: purchaseWindows })
  @IsOptional()
  @IsIn(purchaseWindows)
  window?: (typeof purchaseWindows)[number];

  @ApiPropertyOptional()
  @IsOptional()
  @Matches(/^(unassigned|[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12})$/i)
  supplier?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(120)
  q?: string;
}

class PurchaseOrderRefDto {
  @ApiProperty({ format: 'uuid' })
  orderId!: string;

  @ApiProperty()
  orderNumber!: string;

  @ApiProperty()
  quantity!: number;

  @ApiProperty({ type: String, format: 'date', nullable: true })
  dueDay!: string | null;

  @ApiProperty()
  urgent!: boolean;
}

class PurchaseItemDto {
  @ApiProperty()
  key!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty({ type: String, nullable: true })
  variant!: string | null;

  @ApiProperty({ type: String, nullable: true })
  size!: string | null;

  @ApiProperty({ type: String, nullable: true })
  plating!: string | null;

  @ApiProperty({ type: String, nullable: true })
  imageUrl!: string | null;

  @ApiProperty()
  quantity!: number;

  @ApiProperty({ type: [PurchaseOrderRefDto] })
  orders!: PurchaseOrderRefDto[];
}

class PurchaseSupplierDto {
  @ApiProperty()
  key!: string;

  @ApiProperty()
  name!: string;
}

class PurchaseSupplierGroupDto extends PurchaseSupplierDto {
  @ApiProperty({ type: [PurchaseItemDto] })
  items!: PurchaseItemDto[];
}

export class DailyPurchaseListDto {
  @ApiProperty({ format: 'date' })
  today!: string;

  @ApiProperty({ format: 'date' })
  day!: string;

  @ApiProperty()
  supplierCount!: number;

  @ApiProperty()
  itemCount!: number;

  @ApiProperty()
  quantity!: number;

  @ApiProperty({ type: [PurchaseSupplierDto] })
  suppliers!: PurchaseSupplierDto[];

  @ApiProperty({ type: [PurchaseSupplierGroupDto] })
  groups!: PurchaseSupplierGroupDto[];
}
