import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsInt, IsOptional, IsString, IsUUID, Length, Min } from 'class-validator';

export class RecoverReconciledOrderDto {
  @ApiProperty()
  @IsBoolean()
  dryRun!: boolean;

  @ApiProperty()
  @IsUUID('4')
  expectedAttemptId!: string;

  @ApiProperty()
  @IsString()
  @Length(1, 32)
  expectedOrderNumber!: string;

  @ApiProperty()
  @IsInt()
  @Min(1)
  expectedAmountToman!: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  noExternalRefundConfirmed?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Length(3, 1000)
  resolutionNote?: string;
}
