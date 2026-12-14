import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  Min,
  ValidateNested,
} from 'class-validator';
import { CATALOG_ATTRIBUTE_CODE } from './catalog-attribute.dto';

const giftAttributeCodes = ['gift-recipient', 'gift-occasion', 'gift-style'] as const;

export class GiftAttributeAssignmentItemDto {
  @ApiProperty()
  @Type(() => Object)
  @IsUUID()
  productId!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Object)
  @IsInt()
  @Min(0)
  expectedRevision?: number;
}

export class GiftAttributeAssignmentDto {
  @ApiProperty({ enum: [...giftAttributeCodes] })
  @Type(() => Object)
  @IsIn(giftAttributeCodes)
  code!: (typeof giftAttributeCodes)[number];

  @ApiProperty()
  @Type(() => Object)
  @IsInt()
  @Min(1)
  definitionVersion!: number;

  @ApiProperty()
  @Type(() => Object)
  @IsString()
  @Length(1, 64)
  @Matches(CATALOG_ATTRIBUTE_CODE)
  optionCode!: string;

  @ApiProperty()
  @Type(() => Object)
  @IsBoolean()
  preview!: boolean;

  @ApiProperty({ type: () => [GiftAttributeAssignmentItemDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(30)
  @ArrayUnique((item: GiftAttributeAssignmentItemDto) =>
    typeof item?.productId === 'string' ? item.productId.toLowerCase() : item?.productId,
  )
  @Type(() => GiftAttributeAssignmentItemDto)
  @ValidateNested({ each: true })
  products!: GiftAttributeAssignmentItemDto[];
}

export enum GiftAssignmentStatus {
  READY = 'ready',
  SAVED = 'saved',
  UNCHANGED = 'unchanged',
  EXISTING_VALUE = 'existing_value',
  NOT_APPLICABLE = 'not_applicable',
  NOT_FOUND = 'not_found',
  STALE = 'stale',
}

export class GiftAttributeAssignmentResultDto {
  @ApiProperty()
  productId!: string;

  @ApiPropertyOptional()
  revision?: number;

  @ApiProperty({ enum: GiftAssignmentStatus })
  status!: GiftAssignmentStatus;
}
