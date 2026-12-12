import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiCreatedResponse, ApiOkResponse } from '@nestjs/swagger';
import { RequirePermissions } from '../authorization/permissions.decorator';
import { PERMISSION_CODES } from '../authorization/rbac.constants';
import {
  ProductFormTemplateDto,
  ProductFormTemplatePageDto,
  ProductFormTemplatesQueryDto,
  SaveProductFormTemplateDto,
  UpdateProductFormTemplateDto,
} from './dto/product-form-template.dto';
import { ProductFormTemplatesService } from './product-form-templates.service';

@Controller('catalog/product-form-templates')
export class ProductFormTemplatesController {
  constructor(private readonly templates: ProductFormTemplatesService) {}

  @Get()
  @RequirePermissions(PERMISSION_CODES.CATALOG_READ)
  @ApiOkResponse({ type: ProductFormTemplatePageDto })
  list(@Query() query: ProductFormTemplatesQueryDto) {
    return this.templates.list(query);
  }

  @Post()
  @RequirePermissions(PERMISSION_CODES.CATALOG_WRITE)
  @ApiCreatedResponse({ type: ProductFormTemplateDto })
  create(@Body() dto: SaveProductFormTemplateDto) {
    return this.templates.save(dto);
  }

  @Patch(':id')
  @RequirePermissions(PERMISSION_CODES.CATALOG_WRITE)
  @ApiOkResponse({ type: ProductFormTemplateDto })
  update(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: UpdateProductFormTemplateDto,
  ) {
    return this.templates.save(dto, {
      id: id.toLowerCase(),
      expectedRevision: dto.expectedRevision,
    });
  }
}
