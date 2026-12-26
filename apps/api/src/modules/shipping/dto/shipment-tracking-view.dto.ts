import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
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
import { orderChannelFilters } from '../../orders/order-channel';

export const trackingStates = [
  'active',
  'in-transit',
  'follow-up',
  'late',
  'history',
  'delivered',
] as const;
const trackingMethods = ['POST', 'COURIER'] as const;

export class ShipmentTrackingQueryDto {
  @ApiPropertyOptional({ enum: trackingStates })
  @IsOptional()
  @IsIn(trackingStates)
  state?: (typeof trackingStates)[number];

  @ApiPropertyOptional({ enum: orderChannelFilters })
  @IsOptional()
  @IsIn(orderChannelFilters)
  channel?: (typeof orderChannelFilters)[number];

  @ApiPropertyOptional({ enum: trackingMethods })
  @IsOptional()
  @IsIn(trackingMethods)
  method?: (typeof trackingMethods)[number];

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID('4')
  owner?: string;

  @ApiPropertyOptional({ format: 'date' })
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  from?: string;

  @ApiPropertyOptional({ format: 'date' })
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  to?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(120)
  q?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(10000)
  page?: number;
}

export class ShipmentTrackingRowDto {
  @ApiProperty({ format: 'uuid' })
  orderId!: string;

  @ApiProperty()
  orderNumber!: string;

  @ApiProperty({ enum: orderChannelFilters.filter((channel) => channel !== 'SOCIAL') })
  channel!: string;

  @ApiProperty({ type: String, nullable: true })
  customer!: string | null;

  @ApiProperty({
    enum: ['PENDING', 'READY', 'HANDED_OVER', 'IN_TRANSIT', 'FAILED', 'DELIVERED', 'CANCELLED'],
  })
  status!: string;

  @ApiProperty()
  method!: string;

  @ApiProperty({ type: String, nullable: true })
  trackingCode!: string | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  shippedAt!: Date | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  deliveredAt!: Date | null;

  @ApiProperty({ type: String, format: 'date', nullable: true })
  expectedDay!: string | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  lastTrackingSyncAt!: Date | null;

  @ApiProperty()
  late!: boolean;

  @ApiProperty()
  needsFollowUp!: boolean;
}

class ShipmentTrackingStatsDto {
  @ApiProperty()
  inTransit!: number;

  @ApiProperty()
  followUp!: number;

  @ApiProperty()
  late!: number;

  @ApiProperty()
  delivered!: number;
}

class ShipmentTrackingStaffDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  label!: string;
}

export class ShipmentTrackingViewDto {
  @ApiProperty()
  page!: number;

  @ApiProperty()
  pageSize!: number;

  @ApiProperty()
  total!: number;

  @ApiProperty({ type: ShipmentTrackingStatsDto })
  stats!: ShipmentTrackingStatsDto;

  @ApiProperty({ type: [ShipmentTrackingStaffDto] })
  staff!: ShipmentTrackingStaffDto[];

  @ApiProperty({ type: [ShipmentTrackingRowDto] })
  shipments!: ShipmentTrackingRowDto[];
}
