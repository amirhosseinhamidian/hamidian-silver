import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { SupplierTransferNature } from '../../../generated/prisma/enums';

const dayPattern = /^[1-9]\d{3}-\d{2}-\d{2}$/;
const amountPattern = /^[1-9]\d{0,14}$/;

export class SupplierTransferRangeDto {
  @ApiProperty({ format: 'date' })
  @Matches(dayPattern)
  from!: string;

  @ApiProperty({ format: 'date' })
  @Matches(dayPattern)
  to!: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  supplierId?: string;
}

export class ListSupplierTransfersDto extends SupplierTransferRangeDto {
  @ApiPropertyOptional({ enum: ['period'] })
  @IsOptional()
  @Matches(/^period$/)
  activity?: 'period';

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(150)
  search?: string;

  @ApiPropertyOptional({ description: 'Account UUID or unassigned' })
  @IsOptional()
  @Matches(/^(unassigned|[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/i)
  account?: string;

  @ApiPropertyOptional({ default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100_000)
  page = 1;
}

export class SaveSupplierTransferDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  id!: string;

  @ApiPropertyOptional({ format: 'uuid', nullable: true })
  @IsOptional()
  @IsUUID()
  accountId?: string | null;

  @ApiProperty({ format: 'date' })
  @Matches(dayPattern)
  paidDay!: string;

  @ApiProperty({ type: String, example: '120000' })
  @Matches(amountPattern)
  amountToman!: string;

  @ApiPropertyOptional({ format: 'date', nullable: true })
  @IsOptional()
  @Matches(dayPattern)
  purchaseDay?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @Matches(amountPattern)
  purchaseToman?: string | null;

  @ApiPropertyOptional({ enum: SupplierTransferNature })
  @IsOptional()
  @IsEnum(SupplierTransferNature)
  nature?: SupplierTransferNature;

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string | null;
}

export class CreateSupplierTransferDto extends SaveSupplierTransferDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  supplierId!: string;
}

export class CorrectSupplierTransferDto extends CreateSupplierTransferDto {
  @ApiProperty()
  @IsInt()
  @Min(1)
  @Max(2_147_483_646)
  version!: number;

  @ApiProperty()
  @IsString()
  @MaxLength(500)
  reason!: string;
}

export class CreateSupplierTransferReturnDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  id!: string;

  @ApiPropertyOptional({ format: 'uuid', nullable: true })
  @IsOptional()
  @IsUUID()
  accountId?: string | null;

  @ApiProperty({ format: 'date' })
  @Matches(dayPattern)
  returnedDay!: string;

  @ApiProperty({ type: String })
  @Matches(amountPattern)
  amountToman!: string;

  @ApiProperty()
  @IsString()
  @MaxLength(500)
  reason!: string;
}

export class SupplierTransferValuesDto {
  @ApiProperty({ format: 'uuid' })
  supplierId!: string;
  @ApiProperty({ format: 'date' })
  paidDay!: string;
  @ApiProperty({ type: String })
  amountToman!: string;
  @ApiProperty({ type: String, format: 'date', nullable: true })
  purchaseDay!: string | null;
  @ApiProperty({ type: String, nullable: true })
  purchaseToman!: string | null;
  @ApiProperty({ enum: SupplierTransferNature })
  nature!: SupplierTransferNature;
  @ApiProperty({ type: String, nullable: true })
  note!: string | null;
  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  accountId!: string | null;
}

export class SupplierTransferDto extends SupplierTransferValuesDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;
  @ApiProperty()
  supplierName!: string;
  @ApiProperty({ type: String, nullable: true })
  accountLabel!: string | null;
  @ApiProperty()
  posted!: boolean;
  @ApiProperty()
  version!: number;
}

export class SupplierTransferListDto {
  @ApiProperty({ type: SupplierTransferDto, isArray: true })
  rows!: SupplierTransferDto[];
  @ApiProperty()
  total!: number;
  @ApiProperty()
  limit!: number;
}

export class SupplierTransferReportRowDto {
  @ApiProperty({ format: 'date' })
  day!: string;
  @ApiProperty({ format: 'uuid' })
  supplierId!: string;
  @ApiProperty()
  supplierName!: string;
  @ApiProperty({ type: String })
  paidToman!: string;
  @ApiProperty({ type: String })
  returnedToman!: string;
  @ApiProperty()
  paymentCount!: number;
}

export class SupplierTransferSupplierDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;
  @ApiProperty()
  name!: string;
  @ApiProperty()
  isActive!: boolean;
}

export class SupplierTransferReturnDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;
  @ApiProperty({ format: 'date' })
  returnedDay!: string;
  @ApiProperty({ type: String })
  amountToman!: string;
  @ApiProperty()
  reason!: string;
  @ApiProperty({ type: String, nullable: true })
  accountLabel!: string | null;
  @ApiProperty()
  posted!: boolean;
}

export class SupplierTransferRevisionDto {
  @ApiProperty()
  version!: number;
  @ApiProperty({ format: 'uuid' })
  actorId!: string;
  @ApiProperty({ type: String, nullable: true })
  reason!: string | null;
  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: string;
  @ApiProperty({ type: SupplierTransferValuesDto })
  values!: SupplierTransferValuesDto;
}

export class SupplierTransferDetailDto extends SupplierTransferDto {
  @ApiProperty({ type: SupplierTransferRevisionDto, isArray: true })
  revisions!: SupplierTransferRevisionDto[];
  @ApiProperty({ type: SupplierTransferReturnDto, isArray: true })
  returns!: SupplierTransferReturnDto[];
}
