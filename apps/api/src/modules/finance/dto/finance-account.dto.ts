import { ApiProperty } from '@nestjs/swagger';
import {
  IsBoolean,
  IsEnum,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import { FinanceAccountKind, FinanceAccountPurpose } from '../../../generated/prisma/enums';

export class CreateFinanceAccountDto {
  @ApiProperty({ enum: FinanceAccountKind })
  @IsEnum(FinanceAccountKind)
  kind!: FinanceAccountKind;

  @IsOptional()
  @IsString()
  @Length(1, 150)
  label?: string;

  @IsOptional()
  @IsString()
  @Length(2, 100)
  bankName?: string;

  @IsOptional()
  @IsString()
  @Length(2, 150)
  holderName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  cardNumber?: string;

  @IsOptional()
  @IsString()
  @MaxLength(50)
  accountNumber?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  ibanNumber?: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  gatewayCode?: string;
}

export class UpdateFinanceAccountDto {
  @ApiProperty({ type: String, nullable: true, required: false })
  @ValidateIf((_object, value) => value !== undefined && value !== null)
  @IsString()
  @Length(1, 150)
  label?: string | null;

  @ValidateIf((_object, value) => value !== undefined)
  @IsBoolean()
  isActive?: boolean;
}

export class SetFinanceAccountDefaultDto {
  @ApiProperty({ type: String, nullable: true })
  @ValidateIf((_object, value) => value !== null)
  @IsUUID()
  accountId!: string | null;
}

export class FinanceAccountOptionDto {
  id!: string;

  @ApiProperty({ enum: FinanceAccountKind })
  kind!: FinanceAccountKind;

  label!: string;

  @ApiProperty({ enum: FinanceAccountPurpose, isArray: true })
  defaults!: FinanceAccountPurpose[];
}

export class FinanceAccountResponseDto extends FinanceAccountOptionDto {
  isActive!: boolean;
  isArchived!: boolean;

  @ApiProperty({ type: String, nullable: true })
  bankName!: string | null;

  @ApiProperty({ type: String, nullable: true })
  accountLastFour!: string | null;

  @ApiProperty({ type: String, nullable: true })
  cardLastFour!: string | null;

  @ApiProperty({ type: String, nullable: true })
  gatewayCode!: string | null;

  @ApiProperty({ type: String, nullable: true })
  balanceToman!: string | null;

  balanceComplete!: boolean;
}
