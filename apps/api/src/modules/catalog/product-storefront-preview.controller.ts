import { Controller, Get, Header, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { ApiOkResponse } from '@nestjs/swagger';
import { CurrentPrincipal } from '../auth/current-principal.decorator';
import type { AuthenticatedPrincipal } from '../authorization/authorization.types';
import { RequirePermissions } from '../authorization/permissions.decorator';
import { PERMISSION_CODES } from '../authorization/rbac.constants';
import { CatalogService } from './catalog.service';
import {
  ProductFormDraftVersionQueryDto,
  ProductFormDraftSummaryDto,
} from './dto/product-form-draft.dto';
import { PublicCatalogProductDetailDto } from './dto/public-catalog-response.dto';
import { ProductFormDraftsService } from './product-form-drafts.service';

const uuid = new ParseUUIDPipe({ version: '4' });

@Controller('catalog')
@RequirePermissions(PERMISSION_CODES.CATALOG_READ)
export class ProductStorefrontPreviewController {
  constructor(
    private readonly catalog: CatalogService,
    private readonly drafts: ProductFormDraftsService,
  ) {}

  @Get('product-form-drafts/:draftId/storefront-preview')
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Robots-Tag', 'noindex, nofollow')
  @ApiOkResponse({ type: ProductFormDraftSummaryDto })
  formVersion(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('draftId', uuid) draftId: string,
    @Query() query: ProductFormDraftVersionQueryDto,
  ) {
    return this.drafts.previewVersion(principal.userId, draftId.toLowerCase(), query.version);
  }

  @Get('products/:productId/storefront-preview')
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Robots-Tag', 'noindex, nofollow')
  @ApiOkResponse({ type: PublicCatalogProductDetailDto })
  product(@Param('productId', uuid) productId: string) {
    return this.catalog.getDraftStorefrontPreview(productId.toLowerCase());
  }
}
