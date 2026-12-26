import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsString, IsUUID, Length, Matches, MaxLength, Min } from 'class-validator';

export class CampaignLiveEditDto {
  @Type(() => Object)
  @IsInt()
  @Min(1)
  expectedRevision!: number;

  @Type(() => Object)
  @IsString()
  @Length(1, 150)
  name!: string;

  @Type(() => Object)
  @IsString()
  @MaxLength(500)
  goal!: string;

  @Type(() => Object)
  @IsString()
  @MaxLength(500)
  message!: string;
}

export class PublishCampaignLiveEditDto extends CampaignLiveEditDto {
  @Type(() => Object)
  @IsUUID('4')
  requestId!: string;

  @Type(() => Object)
  @IsString()
  @Length(1, 500)
  reason!: string;

  @Type(() => Object)
  @IsString()
  @Matches(/^[0-9a-f]{64}$/)
  previewFingerprint!: string;
}

export class CopyCampaignDraftDto {
  @Type(() => Object)
  @IsInt()
  @Min(1)
  expectedRevision!: number;

  @Type(() => Object)
  @IsUUID('4')
  requestId!: string;

  @Type(() => Object)
  @IsString()
  @Length(16, 16)
  startsTehran!: string;

  @Type(() => Object)
  @IsString()
  @Length(16, 16)
  endsTehran!: string;
}

export class CampaignLiveEditChangeDto {
  @ApiProperty({ enum: ['name', 'goal', 'message'] })
  field!: 'name' | 'goal' | 'message';
  before!: string;
  after!: string;
}

export class CampaignLiveEditPreviewDto {
  previewFingerprint!: string;

  @ApiProperty({ type: () => [CampaignLiveEditChangeDto] })
  changes!: CampaignLiveEditChangeDto[];
}

const publicationActions = ['APPROVE', 'SCHEDULE', 'PUBLISH_NOW', 'RESUME'] as const;
export class CampaignPublicationGateQueryDto {
  @ApiProperty({ enum: publicationActions })
  @IsIn(publicationActions)
  action!: (typeof publicationActions)[number];
}

export const festivalPublicationSteps = [
  'basics',
  'products',
  'promotion',
  'theme',
  'landing',
  'placements',
  'marketing',
] as const;
export type FestivalPublicationStep = (typeof festivalPublicationSteps)[number];

export class FestivalPublicationIssueDto {
  @ApiProperty({ enum: festivalPublicationSteps })
  step!: FestivalPublicationStep;

  @ApiProperty({ enum: ['BLOCKER', 'WARNING'] })
  severity!: 'BLOCKER' | 'WARNING';

  message!: string;
}

export class CampaignPublicationGateDto {
  revision!: number;
  ready!: boolean;
  @ApiProperty({ type: [String] })
  blockers!: string[];
  @ApiProperty({ type: [String] })
  warnings!: string[];

  @ApiProperty({ type: () => [FestivalPublicationIssueDto], required: false })
  festivalIssues?: FestivalPublicationIssueDto[];
}
