import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsISO8601,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import { TOMAN_INT_MAX } from '../../../common/toman';
import { CreateSocialOrderDto, SocialOrderResultDto } from '../../orders/dto/social-order.dto';

export class SocialInitialReceiptDto {
  @IsUUID('4')
  requestId!: string;

  @IsUUID('4')
  accountId!: string;

  @IsInt()
  @Min(1)
  @Max(TOMAN_INT_MAX)
  amountToman!: number;

  @IsOptional()
  @IsString()
  @Length(4, 120)
  bankReference?: string;

  @IsOptional()
  @IsISO8601({ strict: true, strictSeparator: true })
  @Matches(/T\d\d:\d\d(?::\d\d(?:\.\d{1,3})?)?(?:Z|[+-]\d\d:\d\d)$/)
  receivedAt?: string;
}

export class SocialOrderIntakeDto {
  @IsObject()
  @ValidateNested()
  @Type(() => CreateSocialOrderDto)
  order!: CreateSocialOrderDto;

  @IsOptional()
  @IsString()
  @Length(3, 300)
  duplicateReason?: string;

  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => SocialInitialReceiptDto)
  receipt?: SocialInitialReceiptDto;
}

export class SocialIntakeMultipartDto {
  @IsString()
  @Length(2, 128 * 1024)
  input!: string;
}

export class SocialOrderIntakeResultDto extends SocialOrderResultDto {
  @ApiProperty()
  receivedToman!: number;

  @ApiProperty()
  balanceToman!: number;

  @ApiPropertyOptional({ type: String, nullable: true })
  receiptStatus!: string | null;
}

export class SocialCatalogQueryDto {
  @IsString()
  @Length(2, 100)
  q!: string;
}
