import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsEnum, IsIn, IsOptional, IsString, Length } from 'class-validator';
import {
  CampaignKind,
  CampaignManagementPurpose,
  CampaignStatus,
} from '../../../generated/prisma/client';
import type { CampaignListView } from './campaign.dto';

const views = ['festivals', 'sales', 'marketing'] as const;
export class CampaignOverviewQueryDto {
  @IsString()
  @Length(16, 16)
  fromTehran!: string;

  @IsString()
  @Length(16, 16)
  toTehran!: string;

  @ApiPropertyOptional({ enum: views })
  @IsOptional()
  @IsIn(views)
  view?: CampaignListView;

  @ApiPropertyOptional({ enum: CampaignStatus })
  @IsOptional()
  @IsEnum(CampaignStatus)
  status?: CampaignStatus;
}

export class CampaignOverviewReferenceDto {
  id!: string;
  name!: string;

  @ApiProperty({ enum: CampaignKind })
  kind!: CampaignKind;

  @ApiProperty({ enum: CampaignManagementPurpose, nullable: true })
  managementPurpose!: CampaignManagementPurpose | null;
}

export class CampaignOverviewActivityDto extends CampaignOverviewReferenceDto {
  @ApiProperty({ enum: CampaignStatus })
  status!: CampaignStatus;

  @ApiProperty({ type: String, nullable: true })
  archivedAt!: string | null;

  startsTehran!: string;
  endsTehran!: string;

  @ApiProperty({ type: () => [CampaignOverviewReferenceDto] })
  related!: CampaignOverviewReferenceDto[];
}

const signals = ['PUBLICATION_BLOCKED', 'ENDING_SOON', 'PAUSED'] as const;
export class CampaignOverviewAlertDto {
  @ApiProperty({ enum: signals })
  kind!: (typeof signals)[number];

  @ApiProperty({ type: () => CampaignOverviewReferenceDto })
  activity!: CampaignOverviewReferenceDto;
}

export class CampaignOverviewEndedDto {
  @ApiProperty({ type: () => CampaignOverviewReferenceDto })
  activity!: CampaignOverviewReferenceDto;

  @ApiProperty({ format: 'date-time' })
  endedAt!: string;
}

export class CampaignOverviewDto {
  @ApiProperty({ type: () => [CampaignOverviewActivityDto] })
  activities!: CampaignOverviewActivityDto[];

  hasMore!: boolean;

  @ApiProperty({ type: () => [CampaignOverviewAlertDto] })
  alerts!: CampaignOverviewAlertDto[];

  @ApiProperty({ type: () => [CampaignOverviewEndedDto] })
  recentlyEnded!: CampaignOverviewEndedDto[];
}
