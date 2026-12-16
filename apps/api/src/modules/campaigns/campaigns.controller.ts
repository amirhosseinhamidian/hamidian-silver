import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Header,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
} from '@nestjs/swagger';
import { CurrentPrincipal } from '../auth/current-principal.decorator';
import { Public } from '../auth/public.decorator';
import type { AuthenticatedPrincipal } from '../authorization/authorization.types';
import { RequirePermissions } from '../authorization/permissions.decorator';
import { PERMISSION_CODES } from '../authorization/rbac.constants';
import { CampaignsService } from './campaigns.service';
import { CampaignOverviewDto, CampaignOverviewQueryDto } from './dto/campaign-overview.dto';
import {
  CampaignCollectionOptionsDto,
  CampaignCollectionOptionsQueryDto,
  CampaignProductOptionsDto,
  CampaignProductHydrationDto,
  CampaignProductQueryDto,
  CampaignSimulationDto,
  CampaignSimulationInputDto,
  CampaignTaxonomyOptionsDto,
} from './dto/campaign-operations.dto';
import {
  CampaignDetailDto,
  CampaignDraftCommandDto,
  CampaignListDto,
  CampaignListQueryDto,
  CampaignPageQueryDto,
  CampaignRelatedActivitiesQueryDto,
  CampaignRelatedActivitiesDto,
  CampaignRelationshipsUpdateDto,
  CampaignSummaryDto,
  CampaignTransitionDto,
  CreateCampaignDto,
  PublicCampaignActivityDto,
  PublicCampaignDto,
  UpdateCampaignDto,
} from './dto/campaign.dto';
import {
  CampaignLiveEditDto,
  CampaignLiveEditPreviewDto,
  CampaignPublicationGateDto,
  CampaignPublicationGateQueryDto,
  CopyCampaignDraftDto,
  PublishCampaignLiveEditDto,
} from './dto/campaign-publication.dto';

@Controller({ path: 'campaigns', version: '1' })
export class CampaignsController {
  constructor(private readonly campaigns: CampaignsService) {}

  @Get('public/banner')
  @Public()
  @Header('Cache-Control', 'no-store')
  @ApiOkResponse({ type: PublicCampaignDto })
  publicBanner(): Promise<PublicCampaignDto> {
    return this.campaigns.publicBanner();
  }

  @Get('public/activity')
  @Public()
  @Header('Cache-Control', 'no-store')
  @ApiOkResponse({ type: PublicCampaignActivityDto })
  publicActivity(): Promise<PublicCampaignActivityDto> {
    return this.campaigns.publicActivity();
  }

  @Get()
  @RequirePermissions(PERMISSION_CODES.SETTINGS_READ)
  @ApiOkResponse({ type: CampaignListDto })
  list(@Query() query: CampaignListQueryDto): Promise<CampaignListDto> {
    return this.campaigns.list(query);
  }

  @Get('product-options')
  @RequirePermissions(PERMISSION_CODES.SETTINGS_READ)
  @ApiOkResponse({ type: CampaignProductOptionsDto })
  selectProducts(@Query() query: CampaignProductQueryDto): Promise<CampaignProductOptionsDto> {
    return this.campaigns.selectProducts(query);
  }

  @Get('overview')
  @RequirePermissions(PERMISSION_CODES.SETTINGS_READ)
  @Header('Cache-Control', 'private, no-store')
  @ApiOkResponse({ type: CampaignOverviewDto })
  overview(@Query() query: CampaignOverviewQueryDto): Promise<CampaignOverviewDto> {
    return this.campaigns.overview(query);
  }

  @Post('product-options')
  @HttpCode(200)
  @RequirePermissions(PERMISSION_CODES.SETTINGS_READ)
  @ApiOkResponse({ type: CampaignProductOptionsDto })
  hydrateProducts(@Body() query: CampaignProductHydrationDto): Promise<CampaignProductOptionsDto> {
    return this.campaigns.selectProducts(query);
  }

  @Get('selection-taxonomy')
  @RequirePermissions(PERMISSION_CODES.SETTINGS_READ)
  @ApiOkResponse({ type: CampaignTaxonomyOptionsDto })
  selectionTaxonomy(): Promise<CampaignTaxonomyOptionsDto> {
    return this.campaigns.selectionTaxonomy();
  }

  @Get('collection-options')
  @RequirePermissions(PERMISSION_CODES.SETTINGS_READ)
  @ApiOkResponse({ type: CampaignCollectionOptionsDto })
  selectCollections(
    @Query() query: CampaignCollectionOptionsQueryDto,
  ): Promise<CampaignCollectionOptionsDto> {
    return this.campaigns.selectCollections(query.q, query.page ?? 1, query.visibility);
  }

  @Get(':id')
  @RequirePermissions(PERMISSION_CODES.SETTINGS_READ)
  @ApiOkResponse({ type: CampaignDetailDto })
  detail(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: CampaignPageQueryDto,
  ): Promise<CampaignDetailDto> {
    return this.campaigns.detail(id, query.page ?? 1);
  }

  @Get(':id/relationships')
  @RequirePermissions(PERMISSION_CODES.SETTINGS_READ)
  @ApiOkResponse({ type: CampaignRelatedActivitiesDto })
  relatedActivities(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: CampaignRelatedActivitiesQueryDto,
    @CurrentPrincipal() actor: AuthenticatedPrincipal,
  ): Promise<CampaignRelatedActivitiesDto> {
    return this.campaigns.relatedActivities(
      id,
      query.page ?? 1,
      query,
      actor.permissionCodes.includes(PERMISSION_CODES.FINANCE_READ),
    );
  }

  @Post()
  @RequirePermissions(PERMISSION_CODES.SETTINGS_WRITE)
  @ApiCreatedResponse({ type: CampaignSummaryDto })
  create(
    @Body() input: CreateCampaignDto,
    @CurrentPrincipal() actor: AuthenticatedPrincipal,
  ): Promise<CampaignSummaryDto> {
    return this.campaigns.create(input, actor.userId);
  }

  @Patch(':id')
  @RequirePermissions(PERMISSION_CODES.SETTINGS_WRITE)
  @ApiOkResponse({ type: CampaignSummaryDto })
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() input: UpdateCampaignDto,
    @CurrentPrincipal() actor: AuthenticatedPrincipal,
  ): Promise<CampaignSummaryDto> {
    return this.campaigns.update(id, input, actor.userId);
  }

  @Patch(':id/relationships')
  @RequirePermissions(PERMISSION_CODES.SETTINGS_WRITE)
  @ApiOperation({
    summary: 'Set draft relationships. Omitted fields are kept and null detaches a link.',
  })
  @ApiOkResponse({ type: CampaignSummaryDto })
  @ApiConflictResponse({
    description: 'Stale revision, reused request ID, or incompatible relationships.',
  })
  updateRelationships(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() input: CampaignRelationshipsUpdateDto,
    @CurrentPrincipal() actor: AuthenticatedPrincipal,
  ): Promise<CampaignSummaryDto> {
    return this.campaigns.updateRelationships(id, input, actor.userId);
  }

  @Delete(':id')
  @RequirePermissions(PERMISSION_CODES.SETTINGS_WRITE)
  @ApiOperation({
    summary: 'Discard an unused marketing or version 2 draft while preserving its audit history.',
  })
  @ApiOkResponse({ type: CampaignSummaryDto })
  @ApiConflictResponse({
    description: 'Stale revision, reused request ID, or a draft with dependencies.',
  })
  discardDraft(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() input: CampaignDraftCommandDto,
    @CurrentPrincipal() actor: AuthenticatedPrincipal,
  ): Promise<CampaignSummaryDto> {
    return this.campaigns.discardDraft(id, input, actor.userId);
  }

  @Get(':id/publication-gate')
  @Header('Cache-Control', 'private, no-store')
  @RequirePermissions(PERMISSION_CODES.SETTINGS_READ)
  @ApiOkResponse({ type: CampaignPublicationGateDto })
  publicationGate(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: CampaignPublicationGateQueryDto,
  ) {
    return this.campaigns.publicationGate(id, query.action);
  }

  @Post(':id/live-edit/preview')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  @RequirePermissions(PERMISSION_CODES.SETTINGS_WRITE)
  @ApiOkResponse({ type: CampaignLiveEditPreviewDto })
  previewLiveEdit(@Param('id', ParseUUIDPipe) id: string, @Body() input: CampaignLiveEditDto) {
    return this.campaigns.previewLiveEdit(id, input);
  }

  @Patch(':id/live-edit')
  @RequirePermissions(PERMISSION_CODES.SETTINGS_WRITE)
  @ApiOkResponse({ type: CampaignSummaryDto })
  publishLiveEdit(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() input: PublishCampaignLiveEditDto,
    @CurrentPrincipal() actor: AuthenticatedPrincipal,
  ) {
    return this.campaigns.publishLiveEdit(id, input, actor.userId);
  }

  @Post(':id/copy')
  @RequirePermissions(PERMISSION_CODES.SETTINGS_WRITE)
  @ApiCreatedResponse({ type: CampaignSummaryDto })
  copyDraft(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() input: CopyCampaignDraftDto,
    @CurrentPrincipal() actor: AuthenticatedPrincipal,
  ) {
    return this.campaigns.copyDraft(id, input, actor.userId);
  }

  @Post(':id/simulation')
  @HttpCode(200)
  @RequirePermissions(PERMISSION_CODES.SETTINGS_READ)
  @ApiOkResponse({ type: CampaignSimulationDto })
  simulate(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() input: CampaignSimulationInputDto,
    @CurrentPrincipal() actor: AuthenticatedPrincipal,
  ): Promise<CampaignSimulationDto> {
    if (input.customerId && !actor.permissionCodes.includes(PERMISSION_CODES.ORDERS_READ))
      throw new ForbiddenException('Reading orders is required to simulate a specific customer.');
    return this.campaigns.simulate(id, input);
  }

  @Post(':id/transitions')
  @HttpCode(200)
  @RequirePermissions(PERMISSION_CODES.SETTINGS_WRITE)
  @ApiOkResponse({ type: CampaignSummaryDto })
  transition(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() input: CampaignTransitionDto,
    @CurrentPrincipal() actor: AuthenticatedPrincipal,
  ): Promise<CampaignSummaryDto> {
    return this.campaigns.transition(id, input, actor.userId);
  }
}
