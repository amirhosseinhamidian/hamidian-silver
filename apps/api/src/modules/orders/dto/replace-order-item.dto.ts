import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsObject, IsString, IsUUID, Length, ValidateNested } from 'class-validator';
import { SocialOrderItemDto } from './social-order.dto';

export class RemoveOrderItemDto {
  @IsUUID('4')
  requestId!: string;

  @IsString()
  @Length(3, 500)
  reason!: string;
}

export class ReplaceOrderItemDto extends RemoveOrderItemDto {
  @IsObject()
  @ValidateNested()
  @Type(() => SocialOrderItemDto)
  item!: SocialOrderItemDto;
}

export class OrderItemRemovalResultDto {
  id!: string;

  @ApiProperty({ enum: ['REMOVAL'] })
  kind!: 'REMOVAL';

  orderItemId!: string;
  actorUserId!: string;
  reason!: string;
  totalBefore!: number;
  totalAfter!: number;
  occurredAt!: Date;
}
