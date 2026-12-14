import { ApiProperty, ApiPropertyOptional, OmitType } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsEnum,
  IsISO8601,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';

export enum GiftOptionGroup {
  RECIPIENT = 'recipient',
  OCCASION = 'occasion',
  CATEGORY = 'category',
  STYLE = 'style',
}

export enum GiftRecipientAttribute {
  CURRENT = 'gift-recipient',
  LEGACY = 'intended-for',
}

export class GiftBudgetBandDto {
  @ApiProperty()
  @Type(() => Object)
  @IsString()
  @Length(1, 100)
  @Matches(/\S/u)
  label!: string;

  @ApiProperty()
  @Type(() => Object)
  @IsInt()
  @Min(1)
  @Max(2147483647)
  minToman!: number;

  @ApiProperty({ type: Number, nullable: true })
  @IsOptional()
  @Type(() => Object)
  @IsInt()
  @Min(1)
  @Max(2147483647)
  maxToman!: number | null;

  @ApiProperty()
  @Type(() => Object)
  @IsBoolean()
  enabled!: boolean;
}

export class GiftOptionSettingDto {
  @ApiProperty({ enum: GiftOptionGroup })
  @Type(() => Object)
  @IsEnum(GiftOptionGroup)
  group!: GiftOptionGroup;

  @ApiProperty()
  @Type(() => Object)
  @IsString()
  @Length(1, 180)
  @Matches(/^\S+$/u)
  value!: string;

  @ApiProperty()
  @Type(() => Object)
  @IsBoolean()
  enabled!: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Object)
  @IsInt()
  @Min(0)
  @Max(9999)
  order?: number;

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @Type(() => Object)
  @IsUUID()
  mediaId?: string | null;

  @ApiPropertyOptional({ type: String, isArray: true })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(30)
  @ArrayUnique()
  @IsUUID(undefined, { each: true })
  categoryIds?: string[];
}

export class GiftOccasionPriorityDto {
  @ApiProperty()
  @Type(() => Object)
  @IsString()
  @Length(1, 64)
  @Matches(/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/)
  occasion!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Object)
  @IsString()
  @Length(1, 74)
  @Matches(/^(?:recipient:)?[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/)
  recipient?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Object)
  @IsISO8601({ strict: true })
  startsAt?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Object)
  @IsISO8601({ strict: true })
  endsAt?: string;

  @ApiProperty()
  @Type(() => Object)
  @IsInt()
  @Min(1)
  @Max(100)
  priority!: number;
}

export class GiftPresetDto {
  @ApiProperty()
  @Type(() => Object)
  @IsString()
  @Length(1, 48)
  @Matches(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
  slug!: string;

  @ApiProperty()
  @Type(() => Object)
  @IsString()
  @Length(1, 100)
  @Matches(/\S/u)
  title!: string;

  @ApiProperty()
  @Type(() => Object)
  @IsBoolean()
  enabled!: boolean;

  @ApiProperty()
  @Type(() => Object)
  @IsInt()
  @Min(0)
  @Max(9999)
  order!: number;

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @Type(() => Object)
  @IsUUID()
  mediaId?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Object)
  @IsString()
  @Length(1, 74)
  @Matches(/^(?:recipient:)?[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/)
  recipient?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Object)
  @IsString()
  @Length(1, 64)
  @Matches(/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/)
  occasion?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Object)
  @IsString()
  @Length(1, 180)
  @Matches(/^[^\s\p{Cc}](?:[^\p{Cc}]*[^\s\p{Cc}])?$/u)
  category?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Object)
  @IsString()
  @Length(1, 64)
  @Matches(/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/)
  style?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Object)
  @IsInt()
  @Min(1)
  @Max(2147483647)
  minToman?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Object)
  @IsInt()
  @Min(1)
  @Max(2147483647)
  maxToman?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Object)
  @IsISO8601({ strict: true })
  startsAt?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Object)
  @IsISO8601({ strict: true })
  endsAt?: string;
}

export class GiftPresetMediaDto {
  @ApiProperty() id!: string;
  @ApiProperty({ type: String, nullable: true }) url!: string | null;
  @ApiProperty({ type: String, nullable: true }) altText!: string | null;
  @ApiProperty() mimeType!: string;
}

export class PublicGiftPresetDto extends OmitType(GiftPresetDto, [
  'enabled',
  'order',
  'startsAt',
  'endsAt',
  'mediaId',
] as const) {
  @ApiPropertyOptional({ type: () => GiftPresetMediaDto }) media?: GiftPresetMediaDto;
}

export class GiftFinderConfigurationDto {
  @ApiProperty()
  @Type(() => Object)
  @IsBoolean()
  enabled!: boolean;

  @ApiProperty({ type: () => [GiftBudgetBandDto] })
  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => GiftBudgetBandDto)
  budgetBands!: GiftBudgetBandDto[];

  @ApiProperty({ type: () => [GiftOptionSettingDto] })
  @IsArray()
  @ArrayMaxSize(300)
  @ValidateNested({ each: true })
  @Type(() => GiftOptionSettingDto)
  options!: GiftOptionSettingDto[];

  @ApiProperty({ type: () => [GiftOccasionPriorityDto] })
  @IsArray()
  @ArrayMaxSize(60)
  @ValidateNested({ each: true })
  @Type(() => GiftOccasionPriorityDto)
  priorities!: GiftOccasionPriorityDto[];

  @ApiPropertyOptional({ type: () => [GiftPresetDto] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => GiftPresetDto)
  presets?: GiftPresetDto[];
}

export class UpdateGiftFinderSettingsDto extends GiftFinderConfigurationDto {
  @ApiProperty()
  @Type(() => Object)
  @IsInt()
  @Min(0)
  @Max(2147483646)
  expectedRevision!: number;
}

export class GiftOptionDto {
  @ApiProperty() value!: string;
  @ApiProperty() label!: string;
  @ApiPropertyOptional() categoryId?: string;
  @ApiPropertyOptional({ type: String, isArray: true }) categoryIds?: string[];
  @ApiPropertyOptional({ type: String }) mediaUrl?: string;
  @ApiPropertyOptional({ type: String }) mediaAlt?: string;
  @ApiPropertyOptional({ type: String }) mediaMimeType?: string;
}

export class GiftOptionGroupsDto {
  @ApiProperty({ type: () => [GiftOptionDto] }) recipient!: GiftOptionDto[];
  @ApiProperty({ type: () => [GiftOptionDto] }) occasion!: GiftOptionDto[];
  @ApiProperty({ type: () => [GiftOptionDto] }) category!: GiftOptionDto[];
  @ApiProperty({ type: () => [GiftOptionDto] }) style!: GiftOptionDto[];
}

export class PublicGiftFinderSettingsDto {
  @ApiProperty() enabled!: boolean;
  @ApiProperty({ type: () => GiftOptionGroupsDto }) options!: GiftOptionGroupsDto;
  @ApiProperty({ type: () => [GiftBudgetBandDto] }) budgetBands!: GiftBudgetBandDto[];
  @ApiProperty({ type: () => [GiftOccasionPriorityDto] }) priorities!: GiftOccasionPriorityDto[];
  @ApiPropertyOptional({ type: () => [PublicGiftPresetDto] }) presets?: PublicGiftPresetDto[];
}

export class AdminGiftFinderSettingsDto {
  @ApiProperty() revision!: number;
  @ApiProperty({ type: () => GiftFinderConfigurationDto })
  configuration!: GiftFinderConfigurationDto;
  @ApiProperty({ type: () => GiftOptionGroupsDto }) availableOptions!: GiftOptionGroupsDto;
  @ApiPropertyOptional({ type: () => [GiftPresetMediaDto] }) presetMedia?: GiftPresetMediaDto[];
}
