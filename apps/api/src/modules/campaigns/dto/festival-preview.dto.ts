import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsIn, IsObject, IsOptional, ValidateNested } from 'class-validator';
import { CampaignLandingDraftDto } from './campaign-landing.dto';
import { FestivalDesignDto } from './festival-design.dto';

export const festivalPreviewTiming = ['BEFORE', 'ACTIVE', 'AFTER'] as const;
export type FestivalPreviewTiming = (typeof festivalPreviewTiming)[number];

export class FestivalPreviewDraftDto extends FestivalDesignDto {
  @ApiPropertyOptional({ enum: festivalPreviewTiming })
  @IsOptional()
  @IsIn(festivalPreviewTiming)
  timing?: FestivalPreviewTiming;

  @ApiPropertyOptional({ type: () => CampaignLandingDraftDto })
  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => CampaignLandingDraftDto)
  landing?: CampaignLandingDraftDto;
}
