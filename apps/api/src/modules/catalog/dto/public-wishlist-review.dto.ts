import { ApiProperty } from '@nestjs/swagger';
import { ArrayMaxSize, ArrayMinSize, ArrayUnique, IsArray, IsUUID } from 'class-validator';

export class PublicWishlistReviewRequestDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ArrayUnique()
  @IsUUID('4', { each: true })
  productIds!: string[];
}

export class PublicWishlistProductDto {
  id!: string;
  slug!: string;
  name!: string;
  @ApiProperty({ type: Number, nullable: true })
  salePriceToman!: number | null;
  @ApiProperty({ type: Number, nullable: true })
  compareAtPriceToman!: number | null;
}

export class PublicWishlistReviewDto {
  @ApiProperty({ type: PublicWishlistProductDto, isArray: true })
  items!: PublicWishlistProductDto[];
}
