import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsDateString,
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { OrderStatus, OrderShippingPriority, PaymentStatus } from '../../../generated/prisma/enums';
import { orderChannelFilters } from '../order-channel';

export class ListOrdersQueryDto {
  @IsOptional()
  @IsEnum(OrderStatus)
  status?: OrderStatus;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}

export class AdminListOrdersQueryDto extends ListOrdersQueryDto {
  @ApiPropertyOptional({ enum: orderChannelFilters })
  @IsOptional()
  @IsIn(orderChannelFilters)
  channel?: (typeof orderChannelFilters)[number];

  @ApiPropertyOptional({ type: String, format: 'uuid' })
  @IsOptional()
  @IsUUID('4')
  orderId?: string;
}

const paymentFilters = [...Object.values(PaymentStatus), 'NONE', 'RECEIPT_REVIEW'] as const;

export class AdminOrderOverviewQueryDto extends AdminListOrdersQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(120)
  q?: string;

  @IsOptional()
  @IsDateString({ strict: true })
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  from?: string;

  @IsOptional()
  @IsDateString({ strict: true })
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  to?: string;

  @ApiPropertyOptional({ enum: paymentFilters })
  @IsOptional()
  @IsIn(paymentFilters)
  payment?: (typeof paymentFilters)[number];

  @IsOptional()
  @IsEnum(OrderShippingPriority)
  priority?: OrderShippingPriority;

  @ApiPropertyOptional({ enum: ['attention'] })
  @IsOptional()
  @IsIn(['attention'])
  focus?: 'attention';

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(10_000)
  page?: number;
}

class AdminOrderOverviewStatsDto {
  @ApiProperty({ type: 'integer', minimum: 0 })
  total!: number;

  @ApiProperty({ type: 'integer', minimum: 0 })
  awaitingReview!: number;

  @ApiProperty({ type: 'integer', minimum: 0 })
  processing!: number;

  @ApiProperty({ type: 'integer', minimum: 0 })
  shipped!: number;
}

export class AdminOrderOverviewDto {
  @ApiProperty({
    type: 'array',
    items: {
      type: 'object',
      required: ['id', 'orderNumber', 'channel', 'status', 'createdAt'],
      properties: {
        id: { type: 'string', format: 'uuid' },
        orderNumber: { type: 'string' },
        channel: {
          type: 'string',
          enum: orderChannelFilters.filter((channel) => channel !== 'SOCIAL'),
        },
        status: { type: 'string', enum: Object.values(OrderStatus) },
        createdAt: { type: 'string', format: 'date-time' },
        socialOrderDate: { type: 'string', format: 'date-time', nullable: true },
      },
      additionalProperties: true,
    },
    description:
      'Admin order records. Finance and payment evidence are scoped to the caller permissions.',
  })
  orders!: readonly Record<string, unknown>[];

  @ApiProperty({ type: AdminOrderOverviewStatsDto })
  stats!: AdminOrderOverviewStatsDto;

  @ApiProperty({ type: 'integer', minimum: 1 })
  page!: number;

  @ApiProperty({ type: 'integer', minimum: 1, maximum: 100 })
  limit!: number;
}
