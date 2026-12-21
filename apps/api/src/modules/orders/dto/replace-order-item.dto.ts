import { Type } from 'class-transformer';
import { IsObject, IsString, IsUUID, Length, ValidateNested } from 'class-validator';
import { SocialOrderItemDto } from './social-order.dto';

export class ReplaceOrderItemDto {
  @IsUUID('4')
  requestId!: string;

  @IsString()
  @Length(3, 500)
  reason!: string;

  @IsObject()
  @ValidateNested()
  @Type(() => SocialOrderItemDto)
  item!: SocialOrderItemDto;
}
