import { ApiProperty } from '@nestjs/swagger';
import { IsEnum, IsString, IsUUID, Length } from 'class-validator';
import { OrderStockSource } from '../../../generated/prisma/enums';

export class SetOrderStockSourceDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID('4')
  requestId!: string;

  @ApiProperty({ enum: OrderStockSource, enumName: 'OrderStockSource' })
  @IsEnum(OrderStockSource)
  source!: OrderStockSource;

  @ApiProperty({ enum: OrderStockSource, enumName: 'OrderStockSource' })
  @IsEnum(OrderStockSource)
  expectedSource!: OrderStockSource;

  @ApiProperty()
  @IsString()
  @Length(3, 500)
  reason!: string;
}

export class OrderStockSourceDto {
  @ApiProperty({ enum: OrderStockSource, enumName: 'OrderStockSource' })
  source!: OrderStockSource;
}
