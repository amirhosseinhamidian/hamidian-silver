import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Put,
  Query,
  StreamableFile,
} from '@nestjs/common';
import { ApiOkResponse, ApiProduces } from '@nestjs/swagger';
import { CurrentPrincipal } from '../auth/current-principal.decorator';
import type { AuthenticatedPrincipal } from '../authorization/authorization.types';
import { PERMISSION_CODES } from '../authorization/rbac.constants';
import { RequirePermissions } from '../authorization/permissions.decorator';
import {
  ProductFormDraftVersionQueryDto,
  ProductFormDraftDto,
  ProductFormDraftListQueryDto,
  ProductFormDraftPageDto,
  SaveProductFormDraftDto,
} from './dto/product-form-draft.dto';
import { ProductFormDraftsService } from './product-form-drafts.service';

const uuid = new ParseUUIDPipe({ version: '4' });

@Controller('catalog/product-form-drafts')
@RequirePermissions(PERMISSION_CODES.CATALOG_WRITE)
export class ProductFormDraftsController {
  constructor(private readonly drafts: ProductFormDraftsService) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  @ApiOkResponse({ type: ProductFormDraftPageDto })
  list(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Query() query: ProductFormDraftListQueryDto,
  ) {
    return this.drafts.list(principal.userId, query.page);
  }

  @Get(':draftId')
  @Header('Cache-Control', 'private, no-store')
  @ApiOkResponse({ type: ProductFormDraftDto })
  get(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('draftId', uuid) draftId: string,
  ) {
    return this.drafts.get(principal.userId, draftId.toLowerCase());
  }

  @Put(':draftId')
  @Header('Cache-Control', 'private, no-store')
  @ApiOkResponse({ type: ProductFormDraftDto })
  save(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('draftId', uuid) draftId: string,
    @Body() dto: SaveProductFormDraftDto,
  ) {
    return this.drafts.save(principal.userId, draftId.toLowerCase(), dto);
  }

  @Delete(':draftId')
  @HttpCode(204)
  async remove(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('draftId', uuid) draftId: string,
    @Query() query: ProductFormDraftVersionQueryDto,
  ) {
    await this.drafts.remove(principal.userId, draftId.toLowerCase(), query.version);
  }

  @Get(':draftId/images/:uploadId')
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Robots-Tag', 'noindex, nofollow')
  @Header('X-Content-Type-Options', 'nosniff')
  @ApiProduces('image/jpeg', 'image/png', 'image/webp', 'image/avif')
  @ApiOkResponse({ schema: { type: 'string', format: 'binary' } })
  async image(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('draftId', uuid) draftId: string,
    @Param('uploadId', uuid) uploadId: string,
  ) {
    const image = await this.drafts.image(
      principal.userId,
      draftId.toLowerCase(),
      uploadId.toLowerCase(),
    );
    return new StreamableFile(image.stream, { type: image.mimeType });
  }
}
