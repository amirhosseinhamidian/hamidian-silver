import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiOkResponse } from '@nestjs/swagger';
import { CurrentPrincipal } from '../auth/current-principal.decorator';
import { Public } from '../auth/public.decorator';
import type { AuthenticatedPrincipal } from '../authorization/authorization.types';
import { RequirePermissions } from '../authorization/permissions.decorator';
import { PERMISSION_CODES } from '../authorization/rbac.constants';
import { CampaignLandingsService } from './campaign-landings.service';
import { SeoRedirectResponseDto } from '../seo/dto/seo-redirect-response.dto';
import {
  FestivalPublicPageEditorDto,
  SaveFestivalPublicPageDto,
  festivalPublicSlug,
} from './dto/festival-public-page.dto';
import { PublicCampaignDto, PublicCampaignHeaderDto } from './dto/campaign.dto';
import {
  CampaignLandingDraftDto,
  CampaignLandingEditorDto,
  CampaignLandingPreviewDto,
  CampaignPlacementQueryDto,
  CampaignSitemapDto,
  PublicCampaignLandingDto,
  PublicCampaignLandingQueryDto,
  RestoreFestivalPublicationDto,
  SaveCampaignLandingDto,
  SalesCampaignPageEditorDto,
  SaveSalesCampaignPageDto,
} from './dto/campaign-landing.dto';

@Controller({ path: 'campaigns', version: '1' })
export class CampaignLandingsController {
  constructor(private readonly landings: CampaignLandingsService) {}

  @Public()
  @Get('public/landing/:slug')
  @Header('Cache-Control', 'no-store')
  @ApiOkResponse({ type: PublicCampaignLandingDto })
  readLanding(@Param('slug') slug: string, @Query() query: PublicCampaignLandingQueryDto) {
    if (slug.length > 64 || !festivalPublicSlug.test(slug) || (query.page ?? 1) > 1000)
      throw new NotFoundException('Campaign landing not found.');
    const { page, productsOnly, ...filters } = query;
    return this.landings.publicLanding(slug, page ?? 1, new Date(), filters, productsOnly === '1');
  }

  @Public()
  @Get('public/landing-redirect/:slug')
  @Header('Cache-Control', 'no-store')
  @ApiOkResponse({ type: SeoRedirectResponseDto })
  readFestivalRedirect(@Param('slug') slug: string) {
    if (slug.length > 64 || !festivalPublicSlug.test(slug))
      throw new NotFoundException('Festival redirect not found.');
    return this.landings.publicFestivalRedirect(slug);
  }

  @Get(':id/public-page')
  @Header('Cache-Control', 'private, no-store')
  @RequirePermissions(PERMISSION_CODES.SETTINGS_READ)
  @ApiOkResponse({ type: FestivalPublicPageEditorDto })
  festivalPublicPage(@Param('id', ParseUUIDPipe) id: string) {
    return this.landings.festivalPublicPageEditor(id);
  }

  @Put(':id/public-page')
  @Header('Cache-Control', 'private, no-store')
  @RequirePermissions(PERMISSION_CODES.SETTINGS_WRITE, PERMISSION_CODES.CMS_WRITE)
  @ApiOkResponse({ type: FestivalPublicPageEditorDto })
  saveFestivalPublicPage(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() input: SaveFestivalPublicPageDto,
  ) {
    return this.landings.saveFestivalPublicPage(id, input);
  }

  @Public()
  @Get('public/header')
  @Header('Cache-Control', 'no-store')
  @ApiOkResponse({ type: PublicCampaignHeaderDto })
  header() {
    return this.landings.header();
  }

  @Public()
  @Get('public/placement')
  @Header('Cache-Control', 'no-store')
  @ApiOkResponse({ type: PublicCampaignDto })
  async placement(@Query() query: CampaignPlacementQueryDto): Promise<PublicCampaignDto> {
    if ((query.slot === 'CATEGORY' || query.slot === 'PRODUCT') && !query.slug)
      throw new BadRequestException('A category or product slug is required.');
    if (query.slug?.includes('\0')) throw new BadRequestException('Invalid slug.');
    const result = await this.landings.placement(query.slot, query.slug);
    return { banner: result?.banner ?? null };
  }

  @Public()
  @Get('public/sitemap')
  @Header('Cache-Control', 'no-store')
  @ApiOkResponse({ type: CampaignSitemapDto })
  sitemap() {
    return this.landings.sitemap();
  }

  @Get(':id/landing')
  @RequirePermissions(PERMISSION_CODES.SETTINGS_READ)
  @ApiOkResponse({ type: CampaignLandingEditorDto })
  edit(@Param('id', ParseUUIDPipe) id: string) {
    return this.landings.editor(id);
  }

  @Get(':id/sales-page')
  @RequirePermissions(PERMISSION_CODES.SETTINGS_READ)
  @Header('Cache-Control', 'private, no-store')
  @ApiOkResponse({ type: SalesCampaignPageEditorDto })
  salesPage(@Param('id', ParseUUIDPipe) id: string) {
    return this.landings.salesPageEditor(id);
  }

  @Put(':id/sales-page')
  @RequirePermissions(PERMISSION_CODES.SETTINGS_WRITE)
  @Header('Cache-Control', 'private, no-store')
  @ApiOkResponse({ type: SalesCampaignPageEditorDto })
  saveSalesPage(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() input: SaveSalesCampaignPageDto,
    @CurrentPrincipal() actor: AuthenticatedPrincipal,
  ) {
    return this.landings.saveSalesPage(id, input, actor.userId);
  }

  @Put(':id/landing')
  @RequirePermissions(PERMISSION_CODES.SETTINGS_WRITE)
  @ApiOkResponse({ type: CampaignLandingEditorDto })
  save(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() input: SaveCampaignLandingDto,
    @CurrentPrincipal() actor: AuthenticatedPrincipal,
  ) {
    return this.landings.save(id, input, actor.userId);
  }

  @Post(':id/landing/preview')
  @HttpCode(200)
  @RequirePermissions(PERMISSION_CODES.SETTINGS_READ)
  @ApiOkResponse({ type: CampaignLandingPreviewDto })
  preview(@Param('id', ParseUUIDPipe) id: string, @Body() input: CampaignLandingDraftDto) {
    return this.landings.preview(id, input);
  }

  @Post(':id/landing/restore-publication')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  @RequirePermissions(PERMISSION_CODES.SETTINGS_WRITE)
  @ApiOkResponse({ type: CampaignLandingEditorDto })
  restorePublication(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() input: RestoreFestivalPublicationDto,
    @CurrentPrincipal() actor: AuthenticatedPrincipal,
  ) {
    return this.landings.restorePublication(id, input, actor.userId);
  }
}
