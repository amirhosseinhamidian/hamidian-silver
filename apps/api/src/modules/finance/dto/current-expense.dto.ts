import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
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
import { CurrentExpenseKind } from '../../../generated/prisma/enums';

const date = /^[1-9]\d{3}-\d{2}-\d{2}$/;

export class CurrentExpenseRangeDto {
  @ApiProperty({ format: 'date' })
  @Matches(date)
  from!: string;

  @ApiProperty({ format: 'date' })
  @Matches(date)
  to!: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  categoryId?: string;
}

export class ListCurrentExpensesDto extends CurrentExpenseRangeDto {
  @ApiPropertyOptional({ enum: CurrentExpenseKind })
  @IsOptional()
  @IsEnum(CurrentExpenseKind)
  kind: CurrentExpenseKind = CurrentExpenseKind.OPERATING;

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

export class CreateExpenseCategoryDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  id!: string;

  @ApiProperty()
  @IsString()
  @MaxLength(100)
  name!: string;
}

export class UpdateExpenseCategoryDto {
  @ApiProperty()
  @IsString()
  @MaxLength(100)
  name!: string;

  @ApiProperty()
  @Transform(({ obj, key }) => (obj as Record<string, unknown>)[key])
  @IsBoolean()
  isActive!: boolean;

  @ApiProperty()
  @IsInt()
  @Min(1)
  @Max(2_147_483_646)
  version!: number;
}

export class ExpenseCategoryDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;
  @ApiProperty()
  name!: string;
  @ApiProperty()
  isActive!: boolean;
  @ApiProperty()
  version!: number;
}

class SaveCurrentExpenseDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  id!: string;

  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  categoryId!: string;

  @ApiPropertyOptional({ type: String, format: 'uuid', nullable: true })
  @IsOptional()
  @IsUUID()
  accountId?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(150)
  externalSource?: string | null;

  @ApiProperty({ format: 'date' })
  @Matches(date)
  paidDay!: string;

  @ApiPropertyOptional({ type: String, format: 'date', nullable: true })
  @IsOptional()
  @Matches(date)
  expenseDay?: string | null;

  @ApiPropertyOptional({ type: String, format: 'date', nullable: true })
  @IsOptional()
  @Matches(date)
  reminderDay?: string | null;

  @ApiProperty({ type: String, example: '120000' })
  @Matches(/^[1-9]\d{0,14}$/)
  amountToman!: string;

  @ApiProperty()
  @IsString()
  @MaxLength(500)
  description!: string;
}

export class CreateCurrentExpenseDto extends SaveCurrentExpenseDto {
  @ApiPropertyOptional({ enum: CurrentExpenseKind })
  @IsOptional()
  @IsEnum(CurrentExpenseKind)
  kind?: CurrentExpenseKind;
}

export class CorrectCurrentExpenseDto extends SaveCurrentExpenseDto {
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

export class CurrentExpenseValuesDto {
  @ApiProperty({ enum: CurrentExpenseKind })
  kind!: CurrentExpenseKind;
  @ApiProperty({ format: 'uuid' })
  categoryId!: string;
  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  accountId!: string | null;
  @ApiProperty({ type: String, nullable: true })
  externalSource!: string | null;
  @ApiProperty({ format: 'date' })
  paidDay!: string;
  @ApiProperty({ type: String, format: 'date', nullable: true })
  expenseDay!: string | null;
  @ApiProperty({ type: String, format: 'date', nullable: true })
  reminderDay!: string | null;
  @ApiProperty({ type: String })
  amountToman!: string;
  @ApiProperty()
  description!: string;
}

export class CurrentExpenseDto extends CurrentExpenseValuesDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;
  @ApiProperty()
  categoryName!: string;
  @ApiProperty({ type: String, nullable: true })
  accountLabel!: string | null;
  @ApiProperty()
  posted!: boolean;
  @ApiProperty()
  version!: number;
}

export class CurrentExpenseListDto {
  @ApiProperty({ type: CurrentExpenseDto, isArray: true })
  rows!: CurrentExpenseDto[];
  @ApiProperty()
  total!: number;
  @ApiProperty()
  limit!: number;
}

export class CurrentExpenseRevisionDto {
  @ApiProperty()
  version!: number;
  @ApiProperty({ type: String, nullable: true })
  reason!: string | null;
  @ApiProperty({ format: 'uuid' })
  actorId!: string;
  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: string;
  @ApiProperty({ type: CurrentExpenseValuesDto })
  values!: CurrentExpenseValuesDto;
}

export class CurrentExpenseDetailDto extends CurrentExpenseDto {
  @ApiProperty({ type: CurrentExpenseRevisionDto, isArray: true })
  revisions!: CurrentExpenseRevisionDto[];
}

export class CurrentExpenseReportRowDto {
  @ApiProperty({ format: 'date' })
  day!: string;
  @ApiProperty({ format: 'uuid' })
  categoryId!: string;
  @ApiProperty()
  categoryName!: string;
  @ApiProperty({ type: String })
  amountToman!: string;
  @ApiProperty()
  count!: number;
}

export class ExpenseReminderDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;
  @ApiProperty()
  description!: string;
  @ApiProperty({ format: 'date' })
  reminderDay!: string;
}

export class ExpenseRemindersQueryDto {
  @ApiPropertyOptional({ default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100_000)
  page = 1;
}

export class ExpenseRemindersDto {
  @ApiProperty({ type: ExpenseReminderDto, isArray: true })
  rows!: ExpenseReminderDto[];
  @ApiProperty()
  total!: number;
  @ApiProperty()
  limit!: number;
}
