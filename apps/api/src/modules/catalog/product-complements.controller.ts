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
} from '@nestjs/common';
import { ApiOkResponse } from '@nestjs/swagger';
import { Public } from '../auth/public.decorator';
import { RequirePermissions } from '../authorization/permissions.decorator';
import { PERMISSION_CODES } from '../authorization/rbac.constants';
import { CatalogService } from './catalog.service';
import { ProductComplementRulesService } from './product-complement-rules.service';
import {
  ProductComplementRuleDto,
  ProductComplementRuleInputDto,
  ProductComplementTargetDto,
  PublicComplementDto,
  PublicComplementsQueryDto,
} from './dto/product-complements.dto';

const uuid = new ParseUUIDPipe({ version: '4' });

@Controller('catalog')
export class ProductComplementsController {
  constructor(
    private readonly catalog: CatalogService,
    private readonly rules: ProductComplementRulesService,
  ) {}

  @Get('products/:productId/complements')
  @RequirePermissions(PERMISSION_CODES.CATALOG_READ)
  @Header('Cache-Control', 'private, no-store')
  @ApiOkResponse({ type: ProductComplementTargetDto, isArray: true })
  product(@Param('productId', uuid) id: string) {
    return this.catalog.listProductComplements(id.toLowerCase());
  }

  @Get('complement-rules')
  @RequirePermissions(PERMISSION_CODES.CATALOG_READ)
  @Header('Cache-Control', 'private, no-store')
  @ApiOkResponse({ type: ProductComplementRuleDto, isArray: true })
  listRules() {
    return this.rules.list();
  }

  @Put('complement-rules/:ruleId')
  @RequirePermissions(PERMISSION_CODES.CATALOG_WRITE)
  @ApiOkResponse({ type: ProductComplementRuleDto })
  saveRule(@Param('ruleId', uuid) id: string, @Body() input: ProductComplementRuleInputDto) {
    return this.rules.save(id.toLowerCase(), input);
  }

  @Public()
  @Post('public/complements')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @Header('X-Robots-Tag', 'noindex')
  @ApiOkResponse({ type: PublicComplementDto, isArray: true })
  recommend(@Body() input: PublicComplementsQueryDto) {
    return this.catalog.listPublicComplements(input.sources, input.excluded ?? []);
  }
}
