import { IsInt, IsOptional, IsString, IsUUID, Length, Max, Min } from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { TOMAN_INT_MAX } from '../../../common/toman';

export class CreatePaymentRefundDto {
  @IsUUID('4')
  orderId!: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID('4')
  orderReturnId?: string;

  @IsInt()
  @Min(1)
  @Max(TOMAN_INT_MAX)
  amountToman!: number;

  @IsString()
  @Length(8, 120)
  idempotencyKey!: string;

  @IsOptional()
  @IsString()
  @Length(3, 1000)
  note?: string;
}
