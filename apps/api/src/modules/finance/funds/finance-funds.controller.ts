import { Body, Controller, Get, Header, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiCreatedResponse, ApiOkResponse } from '@nestjs/swagger';
import { CurrentPrincipal } from '../../auth/current-principal.decorator';
import type { AuthenticatedPrincipal } from '../../authorization/authorization.types';
import { RequirePermissions } from '../../authorization/permissions.decorator';
import { PERMISSION_CODES as p } from '../../authorization/rbac.constants';
import {
  ArchiveFinanceFundDto,
  CreateFinanceFundDto,
  FinanceFundDto,
  FinanceFundsPageDto,
  FinanceFundsQueryDto,
} from './finance-funds.dto';
import { FinanceFundsService } from './finance-funds.service';

@Controller('finance/funds')
export class FinanceFundsController {
  constructor(private readonly funds: FinanceFundsService) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  @RequirePermissions(p.FINANCE_READ)
  @ApiOkResponse({ type: FinanceFundsPageDto })
  list(@Query() query: FinanceFundsQueryDto) {
    return this.funds.list(query);
  }

  @Get(':id')
  @Header('Cache-Control', 'private, no-store')
  @RequirePermissions(p.FINANCE_READ)
  @ApiOkResponse({ type: FinanceFundDto })
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.funds.get(id);
  }

  @Post()
  @RequirePermissions(p.FINANCE_READ, p.FINANCE_APPROVE)
  @ApiCreatedResponse({ type: FinanceFundDto })
  create(@Body() dto: CreateFinanceFundDto, @CurrentPrincipal() actor: AuthenticatedPrincipal) {
    return this.funds.create(dto, actor);
  }

  @Post(':id/archive')
  @RequirePermissions(p.FINANCE_READ, p.FINANCE_APPROVE)
  @ApiCreatedResponse({ type: FinanceFundDto })
  archive(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ArchiveFinanceFundDto,
    @CurrentPrincipal() actor: AuthenticatedPrincipal,
  ) {
    return this.funds.archive(id, dto.reason, actor.userId);
  }
}
