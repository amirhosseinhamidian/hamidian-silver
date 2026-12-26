import { ApiProperty, ApiPropertyOptional, PickType } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  Max,
  Min,
} from 'class-validator';
import { INT32_MAX } from '../../../common/int32';
import {
  DedicatedStockDisposition,
  DedicatedSupplyPreference,
} from '../../../generated/prisma/enums';

const manualOperations = ['RECEIPT', 'COUNT', 'CORRECTION'] as const;
export const dedicatedStockOperations = [
  ...manualOperations,
  'RESERVATION',
  'RELEASE',
  'SALE',
  'RETURN',
  'CANCELLATION',
  'COST_REVALUE',
] as const;
type DedicatedStockOperation = (typeof dedicatedStockOperations)[number];

export class DedicatedInventoryPageQueryDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID('4')
  warehouseId!: string;

  @ApiPropertyOptional({ default: 1, minimum: 1, maximum: 100000 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100000)
  page = 1;
}

export class DedicatedInventoryQueryDto extends DedicatedInventoryPageQueryDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID('4')
  productId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Length(1, 120)
  q?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID('4')
  categoryId?: string;

  @ApiPropertyOptional({ enum: ['AVAILABLE', 'HELD', 'RESERVED'] })
  @IsOptional()
  @IsIn(['AVAILABLE', 'HELD', 'RESERVED'])
  stockStatus?: 'AVAILABLE' | 'HELD' | 'RESERVED';

  @ApiPropertyOptional({ enum: ['all', 'registered'], default: 'all' })
  @IsOptional()
  @IsIn(['all', 'registered'])
  scope: 'all' | 'registered' = 'all';
}

export class RecordDedicatedMovementDto extends PickType(DedicatedInventoryPageQueryDto, [
  'warehouseId',
] as const) {
  @ApiProperty({ format: 'uuid' })
  @IsUUID('4')
  id!: string;

  @ApiProperty({ format: 'uuid' })
  @IsUUID('4')
  variantId!: string;

  @ApiProperty({ enum: manualOperations, enumName: 'DedicatedManualStockOperation' })
  @IsIn(manualOperations)
  operation!: (typeof manualOperations)[number];

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID('4')
  lotId?: string;

  @ApiPropertyOptional({ minimum: 1 })
  @Type(() => Object)
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(INT32_MAX)
  expectedVersion?: number;

  @ApiProperty({ minimum: 0, maximum: INT32_MAX })
  @Type(() => Object)
  @IsInt()
  @Min(0)
  @Max(INT32_MAX)
  quantity!: number;

  @ApiProperty({ type: String, example: '18.125' })
  @Type(() => Object)
  @IsString()
  @Matches(/^(?:0|[1-9]\d{0,11})(?:\.\d{1,3})?$/)
  weightGrams!: string;

  @ApiPropertyOptional({ minimum: 1, maximum: 1000 })
  @Type(() => Object)
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(1000)
  purityPermille?: number;

  @ApiPropertyOptional({ type: String })
  @Type(() => Object)
  @IsOptional()
  @IsString()
  @Matches(/^(?:0|[1-9]\d{0,14})$/)
  purchaseCostToman?: string;

  @ApiProperty({ enum: DedicatedStockDisposition, enumName: 'DedicatedStockDisposition' })
  @IsEnum(DedicatedStockDisposition)
  disposition!: DedicatedStockDisposition;

  @ApiProperty()
  @IsString()
  @Length(1, 500)
  reason!: string;
}

export class SetDedicatedPreferenceDto {
  @ApiProperty({ enum: DedicatedSupplyPreference, enumName: 'DedicatedSupplyPreference' })
  @IsEnum(DedicatedSupplyPreference)
  preference!: DedicatedSupplyPreference;

  @ApiProperty({ enum: DedicatedSupplyPreference, enumName: 'DedicatedSupplyPreference' })
  @IsEnum(DedicatedSupplyPreference)
  expectedPreference!: DedicatedSupplyPreference;
}

export class DedicatedPreferenceDto extends PickType(SetDedicatedPreferenceDto, [
  'preference',
] as const) {}

export class DedicatedStockRowDto {
  @ApiProperty({ format: 'uuid' })
  variantId!: string;

  @ApiProperty({ format: 'uuid' })
  productId!: string;

  @ApiProperty()
  productName!: string;

  @ApiProperty({ type: String, nullable: true })
  thumbnailUrl!: string | null;

  @ApiProperty()
  variantLabel!: string;

  @ApiProperty()
  sku!: string;

  @ApiProperty()
  canReceive!: boolean;

  @ApiProperty({ enum: DedicatedSupplyPreference, enumName: 'DedicatedSupplyPreference' })
  preference!: DedicatedSupplyPreference;

  @ApiProperty()
  existingOnHand!: number;

  @ApiProperty()
  existingReserved!: number;

  @ApiProperty()
  quantity!: string;

  @ApiProperty()
  availableQuantity!: string;

  @ApiProperty()
  dedicatedReservedQuantity!: string;

  @ApiProperty()
  heldQuantity!: string;

  @ApiProperty()
  weightGrams!: string;

  @ApiProperty({ type: String, nullable: true })
  purchaseCostToman!: string | null;
}

export class DedicatedStockPageDto {
  @ApiProperty({ type: [DedicatedStockRowDto] })
  rows!: DedicatedStockRowDto[];

  @ApiProperty()
  total!: number;

  @ApiProperty()
  limit!: number;
}

export class DedicatedLotDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  version!: number;

  @ApiProperty()
  quantity!: number;

  @ApiProperty()
  reserved!: number;

  @ApiProperty()
  weightGrams!: string;

  @ApiProperty({ type: Number, nullable: true })
  purityPermille!: number | null;

  @ApiProperty({ type: String, nullable: true })
  purchaseCostToman!: string | null;

  @ApiProperty({ enum: DedicatedStockDisposition, enumName: 'DedicatedStockDisposition' })
  disposition!: DedicatedStockDisposition;

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;
}

export class DedicatedLotsPageDto {
  @ApiProperty({ type: [DedicatedLotDto] })
  rows!: DedicatedLotDto[];

  @ApiProperty()
  total!: number;

  @ApiProperty()
  limit!: number;
}

export class DedicatedMovementDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ enum: dedicatedStockOperations, enumName: 'DedicatedStockOperation' })
  operation!: DedicatedStockOperation;

  @ApiProperty({ type: DedicatedLotDto, nullable: true })
  before!: DedicatedLotDto | null;

  @ApiProperty({ type: DedicatedLotDto })
  after!: DedicatedLotDto;

  @ApiProperty()
  reason!: string;

  @ApiProperty({ format: 'uuid', type: String, nullable: true })
  actorId!: string | null;

  @ApiProperty({ format: 'date-time' })
  recordedAt!: string;
}

export class DedicatedMovementsPageDto {
  @ApiProperty({ type: [DedicatedMovementDto] })
  rows!: DedicatedMovementDto[];

  @ApiProperty()
  total!: number;

  @ApiProperty()
  limit!: number;
}
