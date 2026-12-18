import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';

export class CampaignQuotaProductDto {
  @ApiPropertyOptional({ type: String, format: 'uuid' })
  @IsOptional()
  @IsUUID('4')
  variantId?: string;

  @ApiProperty({ maxLength: 220 })
  @IsString()
  @Length(1, 220)
  slug!: string;
}

export class SaveCampaignQuotaDto extends CampaignQuotaProductDto {
  @ApiPropertyOptional({ type: String, format: 'uuid' })
  @IsOptional()
  @IsUUID('4')
  requestId?: string;

  @ApiPropertyOptional({ type: String, minLength: 1, maxLength: 500 })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @Length(1, 500)
  reason?: string;

  @ApiProperty({ type: 'integer', minimum: 1, maximum: 2_147_483_647 })
  @IsInt()
  @Min(1)
  @Max(2_147_483_647)
  limit!: number;

  @ApiProperty({ type: 'integer', minimum: 0, maximum: 2_147_483_647 })
  @IsInt()
  @Min(0)
  @Max(2_147_483_647)
  manualSold!: number;

  @ApiProperty({ type: 'integer', minimum: 0 })
  @IsInt()
  @Min(0)
  expectedRevision!: number;
}

export class SaveCampaignQuotasDto {
  @ApiProperty({ type: () => SaveCampaignQuotaDto, isArray: true, minItems: 1, maxItems: 50 })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => SaveCampaignQuotaDto)
  items!: SaveCampaignQuotaDto[];
}

export class PublicCampaignQuotaDto {
  @ApiProperty({ format: 'uuid' })
  campaignId!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty({ format: 'date-time' })
  endsAt!: string;

  @ApiProperty({ type: 'integer' })
  limit!: number;

  @ApiProperty({ type: 'integer' })
  sold!: number;

  @ApiProperty({ type: 'integer' })
  remaining!: number;

  @ApiPropertyOptional({ type: Boolean })
  exhausted?: boolean;
}

export class CampaignQuotaAdminDto {
  @ApiPropertyOptional({ type: String, format: 'uuid', nullable: true })
  variantId?: string | null;

  @ApiPropertyOptional({ enum: ['UNCONFIGURED', 'SHARED', 'VARIANT'] })
  mode?: 'UNCONFIGURED' | 'SHARED' | 'VARIANT';

  @ApiPropertyOptional({ type: 'integer', minimum: 0 })
  availableQuota?: number;

  @ApiPropertyOptional({ type: 'integer', minimum: 0 })
  quotaStockShortfall?: number;

  @ApiPropertyOptional({ type: () => CampaignQuotaVariantOptionDto, isArray: true })
  variantOptions?: CampaignQuotaVariantOptionDto[];

  @ApiPropertyOptional({ type: () => CampaignQuotaChangeDto, isArray: true })
  history?: CampaignQuotaChangeDto[];

  @ApiProperty()
  slug!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty({ type: 'integer' })
  limit!: number;

  @ApiProperty({ type: 'integer' })
  manualSold!: number;

  @ApiProperty({ type: 'integer' })
  revision!: number;

  @ApiProperty({ type: 'integer' })
  siteSold!: number;

  @ApiProperty({ type: 'integer' })
  reserved!: number;

  @ApiProperty({ type: 'integer' })
  remaining!: number;

  @ApiProperty({ type: 'integer' })
  sellableStock!: number;
}

export class CampaignQuotaVariantOptionDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;
  label!: string;
  active!: boolean;
}

export class CampaignQuotaChangeDto {
  revision!: number;
  limit!: number;
  manualSold!: number;

  @ApiProperty({ type: Number, nullable: true })
  manualDelta!: number | null;

  @ApiProperty({ type: String, nullable: true })
  reason!: string | null;

  @ApiProperty({ format: 'date-time' })
  recordedAt!: string;

  @ApiProperty({ format: 'uuid' })
  actorUserId!: string;
}

export class CampaignQuotasResultDto {
  @ApiProperty({ type: () => CampaignQuotaAdminDto, isArray: true })
  items!: CampaignQuotaAdminDto[];
}
