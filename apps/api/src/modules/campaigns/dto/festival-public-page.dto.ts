import { ApiProperty } from '@nestjs/swagger';
import {
  IsBoolean,
  IsISO8601,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  MaxLength,
} from 'class-validator';
import { CampaignMediaDto } from './campaign.dto';

export const festivalPublicSlug = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export class SaveFestivalPublicPageDto {
  @ApiProperty({ format: 'date-time' })
  @IsISO8601({ strict: true })
  expectedUpdatedAt!: string;

  @IsString()
  @Length(1, 64)
  @Matches(festivalPublicSlug)
  slug!: string;

  @ApiProperty({ type: String, nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(150)
  seoTitle!: string | null;

  @ApiProperty({ type: String, nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(320)
  seoDescription!: string | null;

  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  @IsOptional()
  @IsUUID()
  shareImageId!: string | null;

  @IsBoolean()
  prelaunchEnabled!: boolean;

  @IsBoolean()
  approveIndexing!: boolean;

  @IsBoolean()
  confirmPathChange!: boolean;
}

export class FestivalPublicPageEditorDto {
  slug!: string;
  recurring!: boolean;
  canRename!: boolean;
  indexApproved!: boolean;
  canApproveIndexing!: boolean;
  prelaunchEnabled!: boolean;

  @ApiProperty({ format: 'date-time' })
  updatedAt!: string;

  @ApiProperty({ type: String, nullable: true })
  seoTitle!: string | null;

  @ApiProperty({ type: String, nullable: true })
  seoDescription!: string | null;

  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  shareImageId!: string | null;

  @ApiProperty({ type: () => CampaignMediaDto, nullable: true })
  shareImage!: CampaignMediaDto | null;

  defaultTitle!: string;
  defaultDescription!: string;
}

export class FestivalPublicSeoDto {
  title!: string;
  description!: string;
  indexable!: boolean;

  @ApiProperty({ type: () => CampaignMediaDto, nullable: true })
  shareImage!: CampaignMediaDto | null;
}
