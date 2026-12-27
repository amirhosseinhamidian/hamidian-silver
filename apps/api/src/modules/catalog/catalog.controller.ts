import type { ProductSourcingDto } from '../pricing/dto/product-sourcing.dto';
import {
  Body,
  BadRequestException,
  Controller,
  ForbiddenException,
  Delete,
  Get,
  Header,
  HttpCode,
  Param,
  Patch,
  ParseUUIDPipe,
  Post,
  Query,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBadRequestResponse,
  ApiBody,
  ApiConflictResponse,
  ApiConsumes,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiQuery,
  ApiTooManyRequestsResponse,
} from '@nestjs/swagger';
import { MEDIA_UPLOAD_LIMIT_BYTES } from '../../config/media-storage';
import { Public } from '../auth/public.decorator';
import { CurrentPrincipal } from '../auth/current-principal.decorator';
import type { AuthenticatedPrincipal } from '../authorization/authorization.types';
import { RequirePermissions } from '../authorization/permissions.decorator';
import { PERMISSION_CODES } from '../authorization/rbac.constants';
import { CatalogMediaService } from './catalog-media.service';
import { CatalogCategoriesService } from './catalog-categories.service';
import { CatalogReferencesService } from './catalog-references.service';
import { CatalogService } from './catalog.service';
import { CatalogVariantsService } from './catalog-variants.service';
import {
  PreviewProductPublicationDto,
  ProductPublicationQualityDto,
} from './dto/product-publication.dto';
import { AdminCatalogProductsQueryDto } from './dto/admin-catalog-products-query.dto';
import { AdminCatalogMediaDto } from './dto/admin-catalog-media.dto';
import { CreateBrandDto } from './dto/create-brand.dto';
import { CreateCategoryDto } from './dto/create-category.dto';
import { CreateCountryDto } from './dto/create-country.dto';
import {
  CatalogSkuSuggestionsDto,
  CatalogSkuSuggestionsResultDto,
  CreateProductDto,
  CreateProductVariantDto,
} from './dto/create-product.dto';
import { CategoryMergeResultDto, MergeCategoryDto } from './dto/merge-category.dto';
import { CreateSizeDto } from './dto/create-size.dto';
import { CreateSizeGroupDto } from './dto/create-size-group.dto';
import { PublicCatalogQueryDto } from './dto/public-catalog-query.dto';
import {
  PublicCatalogFacetsQueryDto,
  PublicFacetedCatalogDto,
} from './dto/public-catalog-facets.dto';
import { PublicCatalogSuggestionsQueryDto } from './dto/public-catalog-suggestions-query.dto';
import {
  PublicWishlistReviewDto,
  PublicWishlistReviewRequestDto,
} from './dto/public-wishlist-review.dto';
import { ReorderProductMediaDto } from './dto/reorder-product-media.dto';
import {
  ProductIdentityCheckDto,
  ProductIdentityCheckResultDto,
} from './dto/product-identity-check.dto';
import {
  PublicCatalogBrandPageDto,
  PublicCatalogCategoryPageDto,
  PublicCatalogProductDetailDto,
  PublicCatalogProductListDto,
  PublicCatalogProductSuggestionsDto,
  PublicCatalogSearchDiscoveryDto,
} from './dto/public-catalog-response.dto';
import { UploadMediaDto } from './dto/upload-media.dto';
import { DuplicateProductDto } from './dto/duplicate-product.dto';
import { UpdateProductDto } from './dto/update-product.dto';
import { UpdateProductMediaDto } from './dto/update-product-media.dto';
import { UpdateProductStatusDto } from './dto/update-product-status.dto';
import { UpdateProductRelationsDto } from './dto/update-product-relations.dto';
import { UpdateCategoryDto } from './dto/update-category.dto';
import { UpdateBrandDto } from './dto/update-brand.dto';
import { UpdateCountryDto } from './dto/update-country.dto';
import {
  BulkUpdateProductVariantsDto,
  BulkUpdateProductVariantsResultDto,
} from './dto/bulk-update-product-variants.dto';
import { UpdateProductVariantDto } from './dto/update-product-variant.dto';
import { UpdateSizeDto } from './dto/update-size.dto';
import { UpdateSizeGroupDto } from './dto/update-size-group.dto';
import type { CatalogUploadFile } from './local-media-storage.service';
import { PublicMediaUrlService } from './public-media-url.service';

function requireProductSourcingPermission(
  dto: ProductSourcingDto,
  principal: AuthenticatedPrincipal,
) {
  if (
    (dto.supplierIds !== undefined ||
      dto.preferredSupplierId !== undefined ||
      dto.supplierPreparationDays !== undefined) &&
    !principal.permissionCodes.includes(PERMISSION_CODES.PRICING_WRITE)
  ) {
    throw new ForbiddenException('ویرایش تأمین محصول به مجوز مدیریت قیمت‌گذاری نیاز دارد.');
  }
}

@Controller('catalog')
export class CatalogController {
  constructor(
    private readonly catalogService: CatalogService,
    private readonly catalogCategoriesService: CatalogCategoriesService,
    private readonly catalogMediaService: CatalogMediaService,
    private readonly catalogReferencesService: CatalogReferencesService,
    private readonly catalogVariantsService: CatalogVariantsService,
    private readonly publicMediaUrlService: PublicMediaUrlService,
  ) {}

  @Public()
  @Get('public/categories')
  @ApiOkResponse({ type: PublicCatalogCategoryPageDto, isArray: true })
  listPublicCategories() {
    return this.catalogService.listPublicCategories();
  }

  @Public()
  @Get('public/brands')
  @ApiOkResponse({ type: PublicCatalogBrandPageDto, isArray: true })
  listPublicBrands() {
    return this.catalogService.listPublicBrands();
  }

  @Public()
  @Get('public/products')
  @ApiOkResponse({ type: PublicCatalogProductListDto })
  listPublicProducts(@Query() query: PublicCatalogQueryDto) {
    return this.catalogService.listPublicProducts(query);
  }

  @Post('public/wishlist-review')
  @Public()
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @ApiOkResponse({ type: PublicWishlistReviewDto })
  reviewWishlist(@Body() dto: PublicWishlistReviewRequestDto): Promise<PublicWishlistReviewDto> {
    return this.catalogService.reviewWishlist(dto.productIds);
  }

  @Public()
  @Post('public/search/facets')
  @HttpCode(200)
  @Header('X-Robots-Tag', 'noindex')
  @ApiOkResponse({ type: PublicFacetedCatalogDto })
  @ApiBadRequestResponse()
  searchPublicCatalog(@Body() query: PublicCatalogFacetsQueryDto) {
    return this.catalogService.searchPublicCatalog(query);
  }

  @Public()
  @Get('public/search/discovery')
  @Header('Cache-Control', 'public, max-age=60, s-maxage=300')
  @Header('X-Robots-Tag', 'noindex, nofollow')
  @ApiOkResponse({ type: PublicCatalogSearchDiscoveryDto })
  listPublicSearchDiscovery(): Promise<PublicCatalogSearchDiscoveryDto> {
    return this.catalogService.listPublicSearchDiscovery();
  }

  @Public()
  @Get('public/search/suggestions')
  @ApiOkResponse({ type: PublicCatalogProductSuggestionsDto })
  @ApiTooManyRequestsResponse({ description: 'Search suggestions are busy.' })
  listPublicProductSuggestions(@Query() query: PublicCatalogSuggestionsQueryDto) {
    return this.catalogService.listPublicProductSuggestions(query.q, query.limit);
  }

  @Public()
  @Get('public/products/:slug')
  @ApiOkResponse({ type: PublicCatalogProductDetailDto })
  @ApiBadRequestResponse()
  @ApiNotFoundResponse()
  @ApiQuery({
    name: 'checkoutStockOnly',
    type: Boolean,
    required: false,
    description: 'Include live availability from the checkout warehouse for each variant.',
  })
  getPublicProduct(
    @Param('slug') slug: string,
    @Query('checkoutStockOnly') checkoutStockOnly?: string,
  ) {
    if (
      checkoutStockOnly !== undefined &&
      checkoutStockOnly !== 'true' &&
      checkoutStockOnly !== 'false'
    ) {
      throw new BadRequestException('checkoutStockOnly must be true or false.');
    }
    return this.catalogService.getPublicProduct(slug, checkoutStockOnly === 'true');
  }

  @Public()
  @Get('public/products/:slug/related')
  @Header('X-Robots-Tag', 'noindex')
  @ApiOkResponse({ type: PublicCatalogProductListDto })
  listPublicRelatedProducts(
    @Param('slug') slug: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    return this.catalogService.listPublicRelatedProducts(slug, Number(page), Number(pageSize));
  }

  @Post('media')
  @RequirePermissions(PERMISSION_CODES.CATALOG_WRITE)
  @UseInterceptors(
    FileInterceptor('file', {
      limits: {
        fileSize: MEDIA_UPLOAD_LIMIT_BYTES,
        files: 1,
      },
    }),
  )
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['file'],
      properties: {
        file: {
          type: 'string',
          format: 'binary',
        },
        altText: {
          type: 'string',
          minLength: 1,
          maxLength: 255,
        },
      },
    },
  })
  @ApiCreatedResponse({ type: AdminCatalogMediaDto })
  async uploadMedia(
    @UploadedFile() file: CatalogUploadFile | undefined,
    @Body() dto: UploadMediaDto,
  ): Promise<AdminCatalogMediaDto> {
    const media = await this.catalogMediaService.upload(file, dto);
    return {
      id: media.id,
      url: this.publicMediaUrlService.resolve(media.storageKey),
      mimeType: media.mimeType,
      altText: media.altText,
    };
  }

  @Post('categories')
  @RequirePermissions(PERMISSION_CODES.CATALOG_WRITE)
  createCategory(@Body() dto: CreateCategoryDto) {
    return this.catalogCategoriesService.create(dto);
  }

  @Post('categories/:categoryId/image')
  @RequirePermissions(PERMISSION_CODES.CATALOG_WRITE)
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: MEDIA_UPLOAD_LIMIT_BYTES, files: 1 },
    }),
  )
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['file'],
      properties: {
        file: { type: 'string', format: 'binary' },
        altText: { type: 'string', minLength: 1, maxLength: 255 },
      },
    },
  })
  uploadCategoryImage(
    @Param('categoryId', new ParseUUIDPipe({ version: '4' })) categoryId: string,
    @UploadedFile() file: CatalogUploadFile | undefined,
    @Body() dto: UploadMediaDto,
  ) {
    return this.catalogMediaService.uploadForCategory(categoryId, file, dto);
  }

  @Delete('categories/:categoryId/image')
  @RequirePermissions(PERMISSION_CODES.CATALOG_WRITE)
  removeCategoryImage(
    @Param('categoryId', new ParseUUIDPipe({ version: '4' })) categoryId: string,
  ) {
    return this.catalogMediaService.removeCategoryImage(categoryId);
  }

  @Post('categories/:categoryId/featured-image')
  @RequirePermissions(PERMISSION_CODES.CATALOG_WRITE)
  @UseInterceptors(
    FileInterceptor('file', { limits: { fileSize: MEDIA_UPLOAD_LIMIT_BYTES, files: 1 } }),
  )
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['file'],
      properties: {
        file: { type: 'string', format: 'binary' },
        altText: { type: 'string', minLength: 1, maxLength: 255 },
      },
    },
  })
  uploadCategoryFeaturedImage(
    @Param('categoryId', new ParseUUIDPipe({ version: '4' })) categoryId: string,
    @UploadedFile() file: CatalogUploadFile | undefined,
    @Body() dto: UploadMediaDto,
  ) {
    return this.catalogMediaService.uploadForCategoryFeaturedImage(categoryId, file, dto);
  }

  @Delete('categories/:categoryId/featured-image')
  @RequirePermissions(PERMISSION_CODES.CATALOG_WRITE)
  removeCategoryFeaturedImage(
    @Param('categoryId', new ParseUUIDPipe({ version: '4' })) categoryId: string,
  ) {
    return this.catalogMediaService.removeCategoryFeaturedImage(categoryId);
  }

  @Post('categories/:categoryId/hero-mobile-image')
  @RequirePermissions(PERMISSION_CODES.CATALOG_WRITE)
  @UseInterceptors(
    FileInterceptor('file', { limits: { fileSize: MEDIA_UPLOAD_LIMIT_BYTES, files: 1 } }),
  )
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['file'],
      properties: {
        file: { type: 'string', format: 'binary' },
        altText: { type: 'string', minLength: 1, maxLength: 255 },
      },
    },
  })
  uploadCategoryMobileHero(
    @Param('categoryId', new ParseUUIDPipe({ version: '4' })) categoryId: string,
    @UploadedFile() file: CatalogUploadFile | undefined,
    @Body() dto: UploadMediaDto,
  ) {
    return this.catalogMediaService.uploadForCategoryMobileHero(categoryId, file, dto);
  }

  @Delete('categories/:categoryId/hero-mobile-image')
  @RequirePermissions(PERMISSION_CODES.CATALOG_WRITE)
  removeCategoryMobileHero(
    @Param('categoryId', new ParseUUIDPipe({ version: '4' })) categoryId: string,
  ) {
    return this.catalogMediaService.removeCategoryMobileHero(categoryId);
  }

  @Get('categories')
  @RequirePermissions(PERMISSION_CODES.CATALOG_READ)
  @ApiOkResponse({ schema: { type: 'array', items: { type: 'object' } } })
  listCategories() {
    return this.catalogCategoriesService.list();
  }

  @Patch('categories/:categoryId')
  @RequirePermissions(PERMISSION_CODES.CATALOG_WRITE)
  updateCategory(
    @Param('categoryId', new ParseUUIDPipe({ version: '4' })) categoryId: string,
    @Body() dto: UpdateCategoryDto,
  ) {
    return this.catalogCategoriesService.update(categoryId, dto);
  }

  @Delete('categories/:categoryId')
  @RequirePermissions(PERMISSION_CODES.CATALOG_WRITE)
  archiveCategory(@Param('categoryId', new ParseUUIDPipe({ version: '4' })) categoryId: string) {
    return this.catalogCategoriesService.archive(categoryId);
  }

  @Post('categories/:categoryId/merge')
  @HttpCode(200)
  @RequirePermissions(PERMISSION_CODES.CATALOG_WRITE)
  @ApiOkResponse({ type: CategoryMergeResultDto })
  mergeCategory(
    @Param('categoryId', new ParseUUIDPipe({ version: '4' })) categoryId: string,
    @Body() dto: MergeCategoryDto,
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
  ) {
    return this.catalogCategoriesService.merge(categoryId, dto, principal.permissionCodes);
  }

  @Post('brands')
  @RequirePermissions(PERMISSION_CODES.CATALOG_WRITE)
  createBrand(@Body() dto: CreateBrandDto) {
    return this.catalogReferencesService.createBrand(dto);
  }

  @Get('brands')
  @RequirePermissions(PERMISSION_CODES.CATALOG_READ)
  listBrands() {
    return this.catalogReferencesService.listBrands();
  }

  @Patch('brands/:brandId')
  @RequirePermissions(PERMISSION_CODES.CATALOG_WRITE)
  updateBrand(
    @Param('brandId', new ParseUUIDPipe({ version: '4' })) brandId: string,
    @Body() dto: UpdateBrandDto,
  ) {
    return this.catalogReferencesService.updateBrand(brandId, dto);
  }

  @Delete('brands/:brandId')
  @RequirePermissions(PERMISSION_CODES.CATALOG_WRITE)
  archiveBrand(@Param('brandId', new ParseUUIDPipe({ version: '4' })) brandId: string) {
    return this.catalogReferencesService.archiveBrand(brandId);
  }

  @Post('brands/:brandId/image')
  @RequirePermissions(PERMISSION_CODES.CATALOG_WRITE)
  @UseInterceptors(
    FileInterceptor('file', { limits: { fileSize: MEDIA_UPLOAD_LIMIT_BYTES, files: 1 } }),
  )
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['file'],
      properties: {
        file: { type: 'string', format: 'binary' },
        altText: { type: 'string', minLength: 1, maxLength: 255 },
      },
    },
  })
  uploadBrandImage(
    @Param('brandId', new ParseUUIDPipe({ version: '4' })) brandId: string,
    @UploadedFile() file: CatalogUploadFile | undefined,
    @Body() dto: UploadMediaDto,
  ) {
    return this.catalogMediaService.uploadForBrand(brandId, file, dto);
  }

  @Delete('brands/:brandId/image')
  @RequirePermissions(PERMISSION_CODES.CATALOG_WRITE)
  removeBrandImage(@Param('brandId', new ParseUUIDPipe({ version: '4' })) brandId: string) {
    return this.catalogMediaService.removeBrandImage(brandId);
  }

  @Post('brands/:brandId/hero-image')
  @RequirePermissions(PERMISSION_CODES.CATALOG_WRITE)
  @UseInterceptors(
    FileInterceptor('file', { limits: { fileSize: MEDIA_UPLOAD_LIMIT_BYTES, files: 1 } }),
  )
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['file'],
      properties: {
        file: { type: 'string', format: 'binary' },
        altText: { type: 'string', minLength: 1, maxLength: 255 },
      },
    },
  })
  uploadBrandHero(
    @Param('brandId', new ParseUUIDPipe({ version: '4' })) brandId: string,
    @UploadedFile() file: CatalogUploadFile | undefined,
    @Body() dto: UploadMediaDto,
  ) {
    return this.catalogMediaService.uploadForBrandHero(brandId, file, dto);
  }

  @Delete('brands/:brandId/hero-image')
  @RequirePermissions(PERMISSION_CODES.CATALOG_WRITE)
  removeBrandHero(@Param('brandId', new ParseUUIDPipe({ version: '4' })) brandId: string) {
    return this.catalogMediaService.removeBrandHero(brandId);
  }

  @Post('brands/:brandId/hero-mobile-image')
  @RequirePermissions(PERMISSION_CODES.CATALOG_WRITE)
  @UseInterceptors(
    FileInterceptor('file', { limits: { fileSize: MEDIA_UPLOAD_LIMIT_BYTES, files: 1 } }),
  )
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['file'],
      properties: {
        file: { type: 'string', format: 'binary' },
        altText: { type: 'string', minLength: 1, maxLength: 255 },
      },
    },
  })
  uploadBrandMobileHero(
    @Param('brandId', new ParseUUIDPipe({ version: '4' })) brandId: string,
    @UploadedFile() file: CatalogUploadFile | undefined,
    @Body() dto: UploadMediaDto,
  ) {
    return this.catalogMediaService.uploadForBrandMobileHero(brandId, file, dto);
  }

  @Delete('brands/:brandId/hero-mobile-image')
  @RequirePermissions(PERMISSION_CODES.CATALOG_WRITE)
  removeBrandMobileHero(@Param('brandId', new ParseUUIDPipe({ version: '4' })) brandId: string) {
    return this.catalogMediaService.removeBrandMobileHero(brandId);
  }

  @Post('countries')
  @RequirePermissions(PERMISSION_CODES.CATALOG_WRITE)
  createCountry(@Body() dto: CreateCountryDto) {
    return this.catalogReferencesService.createCountry(dto);
  }

  @Get('countries')
  @RequirePermissions(PERMISSION_CODES.CATALOG_READ)
  listCountries() {
    return this.catalogReferencesService.listCountries();
  }

  @Patch('countries/:countryId')
  @RequirePermissions(PERMISSION_CODES.CATALOG_WRITE)
  updateCountry(
    @Param('countryId', new ParseUUIDPipe({ version: '4' })) countryId: string,
    @Body() dto: UpdateCountryDto,
  ) {
    return this.catalogReferencesService.updateCountry(countryId, dto);
  }

  @Delete('countries/:countryId')
  @RequirePermissions(PERMISSION_CODES.CATALOG_WRITE)
  archiveCountry(@Param('countryId', new ParseUUIDPipe({ version: '4' })) countryId: string) {
    return this.catalogReferencesService.archiveCountry(countryId);
  }

  @Post('countries/:countryId/image')
  @RequirePermissions(PERMISSION_CODES.CATALOG_WRITE)
  @UseInterceptors(
    FileInterceptor('file', { limits: { fileSize: MEDIA_UPLOAD_LIMIT_BYTES, files: 1 } }),
  )
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['file'],
      properties: {
        file: { type: 'string', format: 'binary' },
        altText: { type: 'string', minLength: 1, maxLength: 255 },
      },
    },
  })
  uploadCountryImage(
    @Param('countryId', new ParseUUIDPipe({ version: '4' })) countryId: string,
    @UploadedFile() file: CatalogUploadFile | undefined,
    @Body() dto: UploadMediaDto,
  ) {
    return this.catalogMediaService.uploadForCountry(countryId, file, dto);
  }

  @Delete('countries/:countryId/image')
  @RequirePermissions(PERMISSION_CODES.CATALOG_WRITE)
  removeCountryImage(@Param('countryId', new ParseUUIDPipe({ version: '4' })) countryId: string) {
    return this.catalogMediaService.removeCountryImage(countryId);
  }

  @Post('sizes')
  @RequirePermissions(PERMISSION_CODES.CATALOG_WRITE)
  createSize(@Body() dto: CreateSizeDto) {
    return this.catalogVariantsService.createSize(dto);
  }

  @Post('size-groups')
  @RequirePermissions(PERMISSION_CODES.CATALOG_WRITE)
  createSizeGroup(@Body() dto: CreateSizeGroupDto) {
    return this.catalogVariantsService.createSizeGroup(dto);
  }

  @Get('size-groups')
  @RequirePermissions(PERMISSION_CODES.CATALOG_READ)
  listSizeGroups() {
    return this.catalogVariantsService.listSizeGroups();
  }

  @Patch('size-groups/:groupId')
  @RequirePermissions(PERMISSION_CODES.CATALOG_WRITE)
  updateSizeGroup(
    @Param('groupId', new ParseUUIDPipe({ version: '4' })) groupId: string,
    @Body() dto: UpdateSizeGroupDto,
  ) {
    return this.catalogVariantsService.updateSizeGroup(groupId, dto);
  }

  @Get('sizes')
  @RequirePermissions(PERMISSION_CODES.CATALOG_READ)
  listSizes() {
    return this.catalogVariantsService.listSizes();
  }

  @Patch('sizes/:sizeId')
  @RequirePermissions(PERMISSION_CODES.CATALOG_WRITE)
  updateSize(
    @Param('sizeId', new ParseUUIDPipe({ version: '4' })) sizeId: string,
    @Body() dto: UpdateSizeDto,
  ) {
    return this.catalogVariantsService.updateSize(sizeId, dto);
  }

  @Post('variant-sku-suggestions')
  @RequirePermissions(PERMISSION_CODES.CATALOG_WRITE)
  @ApiCreatedResponse({ type: CatalogSkuSuggestionsResultDto })
  suggestVariantSkus(@Body() dto: CatalogSkuSuggestionsDto) {
    return this.catalogVariantsService.suggestVariantSkus(dto.count);
  }

  @Post('products')
  @RequirePermissions(PERMISSION_CODES.CATALOG_WRITE)
  createProduct(
    @Body() dto: CreateProductDto,
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
  ) {
    requireProductSourcingPermission(dto, principal);
    return this.catalogService.createProduct(
      dto,
      principal.userId,
      principal.permissionCodes.includes(PERMISSION_CODES.INVENTORY_WRITE),
    );
  }

  @Post('products/identity-check')
  @HttpCode(200)
  @RequirePermissions(PERMISSION_CODES.CATALOG_WRITE)
  @ApiOkResponse({ type: ProductIdentityCheckResultDto })
  checkProductIdentity(@Body() dto: ProductIdentityCheckDto) {
    return this.catalogService.checkProductIdentity(dto);
  }

  @Post('products/publication-quality')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  @RequirePermissions(PERMISSION_CODES.CATALOG_WRITE)
  @ApiOkResponse({ type: ProductPublicationQualityDto })
  previewPublication(
    @Body() dto: PreviewProductPublicationDto,
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
  ) {
    return this.catalogService.previewPublication(
      dto,
      principal.permissionCodes.includes(PERMISSION_CODES.INVENTORY_WRITE),
    );
  }

  @Post('products/:productId/duplicates')
  @RequirePermissions(PERMISSION_CODES.CATALOG_WRITE)
  duplicateProduct(
    @Param('productId', new ParseUUIDPipe({ version: '4' })) productId: string,
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Body() dto: DuplicateProductDto,
  ) {
    requireProductSourcingPermission(dto, principal);
    return this.catalogService.createProduct(dto, principal.userId, false, productId.toLowerCase());
  }

  @Post('products/:productId/media')
  @RequirePermissions(PERMISSION_CODES.CATALOG_WRITE)
  @UseInterceptors(
    FileInterceptor('file', {
      limits: {
        fileSize: MEDIA_UPLOAD_LIMIT_BYTES,
        files: 1,
      },
    }),
  )
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['file'],
      properties: {
        file: { type: 'string', format: 'binary' },
        altText: { type: 'string', minLength: 1, maxLength: 255 },
      },
    },
  })
  uploadProductMedia(
    @Param('productId', new ParseUUIDPipe({ version: '4' })) productId: string,
    @UploadedFile() file: CatalogUploadFile | undefined,
    @Body() dto: UploadMediaDto,
  ) {
    return this.catalogMediaService.uploadForProduct(productId, file, dto);
  }

  @Post('products/:productId/media/:mediaId')
  @RequirePermissions(PERMISSION_CODES.CATALOG_WRITE)
  @UseInterceptors(
    FileInterceptor('file', { limits: { fileSize: MEDIA_UPLOAD_LIMIT_BYTES, files: 1 } }),
  )
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['file'],
      properties: {
        file: { type: 'string', format: 'binary' },
        altText: { type: 'string', minLength: 1, maxLength: 255 },
      },
    },
  })
  replaceProductMedia(
    @Param('productId', new ParseUUIDPipe({ version: '4' })) productId: string,
    @Param('mediaId', new ParseUUIDPipe({ version: '4' })) mediaId: string,
    @UploadedFile() file: CatalogUploadFile | undefined,
    @Body() dto: UploadMediaDto,
  ) {
    return this.catalogMediaService.replaceProductMedia(productId, mediaId, file, dto);
  }

  @Get('products')
  @RequirePermissions(PERMISSION_CODES.CATALOG_READ)
  listProducts(@Query() query: AdminCatalogProductsQueryDto) {
    return this.catalogService.listProducts(query);
  }

  @Get('products/:productId')
  @RequirePermissions(PERMISSION_CODES.CATALOG_READ)
  getProduct(@Param('productId', new ParseUUIDPipe({ version: '4' })) productId: string) {
    return this.catalogService.getProduct(productId);
  }

  @Get('products/:productId/relations')
  @RequirePermissions(PERMISSION_CODES.CATALOG_READ)
  listProductRelations(@Param('productId', new ParseUUIDPipe({ version: '4' })) productId: string) {
    return this.catalogService.listProductRelations(productId);
  }

  @Get('products/:productId/publication-quality')
  @Header('Cache-Control', 'private, no-store')
  @RequirePermissions(PERMISSION_CODES.CATALOG_WRITE)
  @ApiOkResponse({ type: ProductPublicationQualityDto })
  getPublicationQuality(
    @Param('productId', new ParseUUIDPipe({ version: '4' })) productId: string,
  ) {
    return this.catalogService.getPublicationQuality(productId);
  }

  @Patch('products/:productId/relations')
  @RequirePermissions(PERMISSION_CODES.CATALOG_WRITE)
  updateProductRelations(
    @Param('productId', new ParseUUIDPipe({ version: '4' })) productId: string,
    @Body() dto: UpdateProductRelationsDto,
  ) {
    return this.catalogService.updateProductRelations(productId, dto.relatedProductIds);
  }

  @Post('products/:productId/variants')
  @RequirePermissions(PERMISSION_CODES.CATALOG_WRITE)
  createProductVariant(
    @Param('productId', new ParseUUIDPipe({ version: '4' })) productId: string,
    @Body() dto: CreateProductVariantDto,
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
  ) {
    return this.catalogVariantsService.createVariant(
      productId,
      dto,
      principal.userId,
      principal.permissionCodes.includes(PERMISSION_CODES.INVENTORY_WRITE),
    );
  }

  @Patch('products/:productId/variants')
  @RequirePermissions(PERMISSION_CODES.CATALOG_WRITE)
  @ApiOkResponse({ type: BulkUpdateProductVariantsResultDto })
  @ApiBadRequestResponse({ description: 'Invalid variant values or repeated row.' })
  @ApiForbiddenResponse({ description: 'Catalog write permission required.' })
  @ApiNotFoundResponse({ description: 'Product or one of its variants was not found.' })
  @ApiConflictResponse({ description: 'A variant changed after the form was loaded.' })
  bulkUpdateProductVariants(
    @Param('productId', new ParseUUIDPipe({ version: '4' })) productId: string,
    @Body() dto: BulkUpdateProductVariantsDto,
  ) {
    return this.catalogVariantsService.bulkUpdateVariants(productId, dto);
  }

  @Patch('products/:productId/variants/:variantId')
  @RequirePermissions(PERMISSION_CODES.CATALOG_WRITE)
  updateProductVariant(
    @Param('productId', new ParseUUIDPipe({ version: '4' })) productId: string,
    @Param('variantId', new ParseUUIDPipe({ version: '4' })) variantId: string,
    @Body() dto: UpdateProductVariantDto,
  ) {
    return this.catalogVariantsService.updateVariant(productId, variantId, dto);
  }

  @Patch('products/:productId')
  @RequirePermissions(PERMISSION_CODES.CATALOG_WRITE)
  updateProduct(
    @Param('productId', new ParseUUIDPipe({ version: '4' })) productId: string,
    @Body() dto: UpdateProductDto,
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
  ) {
    requireProductSourcingPermission(dto, principal);
    return this.catalogService.updateProduct(productId, dto, principal.userId);
  }

  @Patch('products/:productId/status')
  @RequirePermissions(PERMISSION_CODES.CATALOG_WRITE)
  updateProductStatus(
    @Param('productId', new ParseUUIDPipe({ version: '4' })) productId: string,
    @Body() dto: UpdateProductStatusDto,
  ) {
    return this.catalogService.updateProductStatus(productId, dto.status);
  }

  @Patch('products/:productId/media/order')
  @RequirePermissions(PERMISSION_CODES.CATALOG_WRITE)
  reorderProductMedia(
    @Param('productId', new ParseUUIDPipe({ version: '4' })) productId: string,
    @Body() dto: ReorderProductMediaDto,
  ) {
    return this.catalogMediaService.reorderProductMedia(
      productId,
      dto.mediaIds,
      dto.expectedMediaIds,
    );
  }

  @Patch('products/:productId/media/:mediaId')
  @RequirePermissions(PERMISSION_CODES.CATALOG_WRITE)
  updateProductMedia(
    @Param('productId', new ParseUUIDPipe({ version: '4' })) productId: string,
    @Param('mediaId', new ParseUUIDPipe({ version: '4' })) mediaId: string,
    @Body() dto: UpdateProductMediaDto,
  ) {
    return this.catalogMediaService.updateProductMedia(productId, mediaId, dto);
  }

  @Delete('products/:productId/media/:mediaId')
  @RequirePermissions(PERMISSION_CODES.CATALOG_WRITE)
  removeProductMedia(
    @Param('productId', new ParseUUIDPipe({ version: '4' })) productId: string,
    @Param('mediaId', new ParseUUIDPipe({ version: '4' })) mediaId: string,
  ) {
    return this.catalogMediaService.removeProductMedia(productId, mediaId);
  }
}
