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
import { PlatingExpensePurpose } from '../../../generated/prisma/enums';

const dayPattern = /^[1-9]\d{3}-\d{2}-\d{2}$/;

export class PlatingExpenseRangeDto {
  @ApiProperty({ format: 'date' })
  @Matches(dayPattern)
  from!: string;

  @ApiProperty({ format: 'date' })
  @Matches(dayPattern)
  to!: string;
}

export class ListPlatingExpensesDto extends PlatingExpenseRangeDto {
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

export class CreatePlatingExpenseDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  id!: string;

  @ApiPropertyOptional({ type: String, format: 'uuid', nullable: true })
  @IsOptional()
  @IsUUID()
  accountId?: string | null;

  @ApiProperty({ format: 'date' })
  @Matches(dayPattern)
  paidDay!: string;

  @ApiPropertyOptional({ type: String, format: 'date', nullable: true })
  @IsOptional()
  @Matches(dayPattern)
  serviceDay?: string | null;

  @ApiProperty({ type: String, example: '120000' })
  @Matches(/^[1-9]\d{0,14}$/)
  amountToman!: string;

  @ApiPropertyOptional({ type: Number, nullable: true })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(2_147_483_647)
  productCount?: number | null;

  @ApiPropertyOptional({ enum: PlatingExpensePurpose })
  @IsOptional()
  @IsEnum(PlatingExpensePurpose)
  purpose?: PlatingExpensePurpose;

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string | null;
}

class PlatingExpenseChangeDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  id!: string;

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

export class VoidPlatingExpenseDto extends PlatingExpenseChangeDto {}

export class CorrectPlatingExpenseDto extends CreatePlatingExpenseDto {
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

export class PlatingExpenseValuesDto {
  @ApiProperty({ format: 'date' })
  paidDay!: string;
  @ApiProperty({ type: String, format: 'date', nullable: true })
  serviceDay!: string | null;
  @ApiProperty({ type: String })
  amountToman!: string;
  @ApiProperty({ type: Number, nullable: true })
  productCount!: number | null;
  @ApiProperty({ enum: PlatingExpensePurpose })
  purpose!: PlatingExpensePurpose;
  @ApiProperty({ type: String, nullable: true })
  note!: string | null;
  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  accountId!: string | null;
}

export class PlatingExpenseDto extends PlatingExpenseValuesDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;
  @ApiProperty({ type: String, nullable: true })
  accountLabel!: string | null;
  @ApiProperty()
  posted!: boolean;
  @ApiProperty()
  version!: number;
  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  voidedAt!: string | null;
}

export class PlatingExpenseListDto {
  @ApiProperty({ type: PlatingExpenseDto, isArray: true })
  rows!: PlatingExpenseDto[];
  @ApiProperty()
  total!: number;
  @ApiProperty()
  limit!: number;
}

export class PlatingExpenseReportRowDto {
  @ApiProperty({ format: 'date' })
  day!: string;
  @ApiProperty({ type: String })
  amountToman!: string;
  @ApiProperty({ type: String, nullable: true })
  productCount!: string | null;
  @ApiProperty()
  missingCount!: number;
  @ApiProperty()
  entries!: number;
}

export class PlatingExpenseRevisionDto {
  @ApiProperty()
  version!: number;
  @ApiProperty()
  action!: string;
  @ApiProperty({ format: 'uuid' })
  actorId!: string;
  @ApiProperty({ type: String, nullable: true })
  reason!: string | null;
  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: string;
  @ApiProperty({ type: PlatingExpenseValuesDto })
  values!: PlatingExpenseValuesDto;
}

export class PlatingExpenseDetailDto extends PlatingExpenseDto {
  @ApiProperty({ type: PlatingExpenseRevisionDto, isArray: true })
  revisions!: PlatingExpenseRevisionDto[];
}
