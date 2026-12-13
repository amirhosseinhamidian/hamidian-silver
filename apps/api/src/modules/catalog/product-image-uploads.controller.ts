import {
  Body,
  Controller,
  Delete,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBody, ApiConsumes, ApiCreatedResponse, ApiOkResponse, ApiQuery } from '@nestjs/swagger';
import { MEDIA_UPLOAD_LIMIT_BYTES } from '../../config/media-storage';
import { CurrentPrincipal } from '../auth/current-principal.decorator';
import type { AuthenticatedPrincipal } from '../authorization/authorization.types';
import { RequirePermissions } from '../authorization/permissions.decorator';
import { PERMISSION_CODES } from '../authorization/rbac.constants';
import { SupplierImportsService } from '../supplier-imports/supplier-imports.service';
import { CatalogMediaService } from './catalog-media.service';
import {
  AttachProductImageUploadsDto,
  CancelProductImageUploadResultDto,
  ProductGalleryImageResultDto,
  ProductImageUploadResultDto,
  SupplierProductImageUploadDto,
} from './dto/product-image-upload.dto';
import type { CatalogUploadFile } from './local-media-storage.service';
import { ProductImageUploadsService } from './product-image-uploads.service';

const uuid = new ParseUUIDPipe({ version: '4' });

@Controller('catalog')
@RequirePermissions(PERMISSION_CODES.CATALOG_WRITE)
export class ProductImageUploadsController {
  constructor(
    private readonly uploads: ProductImageUploadsService,
    private readonly gallery: CatalogMediaService,
    private readonly supplierImports: SupplierImportsService,
  ) {}

  @Post('image-uploads/:sessionId/:uploadId')
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: MEDIA_UPLOAD_LIMIT_BYTES, files: 1, fields: 0 },
    }),
  )
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['file'],
      properties: { file: { type: 'string', format: 'binary' } },
    },
  })
  @ApiQuery({ name: 'productId', required: false, type: String })
  @ApiCreatedResponse({ type: ProductImageUploadResultDto })
  uploadLocal(
    @Param('sessionId', uuid) sessionId: string,
    @Param('uploadId', uuid) uploadId: string,
    @Query('productId', new ParseUUIDPipe({ version: '4', optional: true }))
    productId: string | undefined,
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @UploadedFile() file: CatalogUploadFile | undefined,
  ) {
    return this.uploads.uploadLocal(
      uploadId.toLowerCase(),
      {
        actorId: principal.userId,
        sessionId: sessionId.toLowerCase(),
        productId: productId?.toLowerCase(),
      },
      file,
    );
  }

  @Post('image-uploads/:sessionId/:uploadId/supplier')
  @ApiCreatedResponse({ type: ProductImageUploadResultDto })
  uploadSupplier(
    @Param('sessionId', uuid) sessionId: string,
    @Param('uploadId', uuid) uploadId: string,
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Body() dto: SupplierProductImageUploadDto,
  ) {
    const draftId = dto.draftId.toLowerCase();
    return this.uploads.uploadSupplier(
      uploadId.toLowerCase(),
      { actorId: principal.userId, sessionId: sessionId.toLowerCase() },
      draftId,
      dto.index,
      () => this.supplierImports.downloadDraftImage(draftId, dto.index, true, dto.sourceImageUrl),
      dto.sourceImageUrl,
    );
  }

  @Delete('image-uploads/:sessionId/:uploadId')
  @ApiOkResponse({ type: CancelProductImageUploadResultDto })
  cancel(
    @Param('sessionId', uuid) sessionId: string,
    @Param('uploadId', uuid) uploadId: string,
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
  ) {
    return this.uploads.cancel(uploadId.toLowerCase(), {
      actorId: principal.userId,
      sessionId: sessionId.toLowerCase(),
    });
  }

  @Post('products/:productId/media-uploads')
  @ApiCreatedResponse({ type: ProductGalleryImageResultDto, isArray: true })
  attach(
    @Param('productId', uuid) productId: string,
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Body() dto: AttachProductImageUploadsDto,
  ) {
    return this.gallery.attachProductImages(productId.toLowerCase(), principal.userId, dto);
  }
}
