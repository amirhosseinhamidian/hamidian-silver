import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsEnum, IsOptional, IsUUID } from 'class-validator';
import { PaymentReconciliationStatus } from '../../../generated/prisma/enums';

export class ListPaymentReconciliationsQueryDto {
  @IsOptional()
  @IsEnum(PaymentReconciliationStatus)
  status?: PaymentReconciliationStatus;

  @ApiPropertyOptional({ type: String, format: 'uuid' })
  @IsOptional()
  @IsUUID('4')
  orderId?: string;
}
