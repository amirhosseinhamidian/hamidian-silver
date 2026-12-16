import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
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
import {
  AdminPromotionDto,
  CampaignBatchPriceQueryDto,
  CampaignBatchPriceResultDto,
  CampaignProductPricePreviewDto,
  CampaignProductPriceQueryDto,
  PublicPromotionsDto,
  SavePromotionDto,
  V2PromotionReadinessDto,
} from './dto/promotion.dto';
import { PromotionsService } from './promotions.service';

@Controller('promotions')
export class PromotionsController {
  constructor(private readonly promotions: PromotionsService) {}

  @Public()
  @Get('public')
  @Header('Cache-Control', 'no-store')
  @ApiOkResponse({ type: PublicPromotionsDto })
  listPublic(): Promise<PublicPromotionsDto> {
    return this.promotions.publicPromotions();
  }

  @Get(':campaignId/readiness')
  @Header('Cache-Control', 'private, no-store')
  @RequirePermissions(PERMISSION_CODES.SETTINGS_READ)
  @ApiOkResponse({ type: V2PromotionReadinessDto })
  readiness(
    @Param('campaignId', ParseUUIDPipe) campaignId: string,
  ): Promise<V2PromotionReadinessDto> {
    return this.promotions.v2Readiness(campaignId);
  }

  @Get(':campaignId')
  @RequirePermissions(PERMISSION_CODES.SETTINGS_READ)
  @ApiOkResponse({ type: AdminPromotionDto })
  read(@Param('campaignId', ParseUUIDPipe) campaignId: string): Promise<AdminPromotionDto> {
    return this.promotions.adminRule(campaignId);
  }

  @Get(':campaignId/product-preview')
  @RequirePermissions(PERMISSION_CODES.SETTINGS_READ)
  @ApiOkResponse({ type: CampaignProductPricePreviewDto })
  previewProduct(
    @Param('campaignId', ParseUUIDPipe) campaignId: string,
    @Query() query: CampaignProductPriceQueryDto,
  ): Promise<CampaignProductPricePreviewDto> {
    return this.promotions.productPricePreview(campaignId, query.slug);
  }

  @Post(':campaignId/price-preview')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  @RequirePermissions(PERMISSION_CODES.SETTINGS_READ)
  @ApiOkResponse({ type: CampaignBatchPriceResultDto })
  previewPrices(
    @Param('campaignId', ParseUUIDPipe) campaignId: string,
    @Body() input: CampaignBatchPriceQueryDto,
  ): Promise<CampaignBatchPriceResultDto> {
    return this.promotions.batchPricePreview(campaignId, input);
  }

  @Put(':campaignId')
  @RequirePermissions(PERMISSION_CODES.SETTINGS_WRITE)
  @ApiOkResponse({ type: AdminPromotionDto })
  save(
    @Param('campaignId', ParseUUIDPipe) campaignId: string,
    @Body() input: SavePromotionDto,
    @CurrentPrincipal() actor: AuthenticatedPrincipal,
  ): Promise<AdminPromotionDto> {
    return this.promotions.save(campaignId, input, actor.userId);
  }
}
