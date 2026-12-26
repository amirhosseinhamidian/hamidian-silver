import { Body, Controller, Get, Header, Post, Query } from '@nestjs/common';
import { ApiCreatedResponse, ApiOkResponse } from '@nestjs/swagger';
import { CurrentPrincipal } from '../../auth/current-principal.decorator';
import type { AuthenticatedPrincipal } from '../../authorization/authorization.types';
import { RequirePermissions } from '../../authorization/permissions.decorator';
import { PERMISSION_CODES as p } from '../../authorization/rbac.constants';
import {
  MarketRateDto,
  MarketRateQueryDto,
  MarketRateSnapshotDto,
  RecordMarketRateDto,
} from './market-rates.dto';
import { MarketRatesService } from './market-rates.service';

@Controller('finance/market-rates')
export class MarketRatesController {
  constructor(private readonly rates: MarketRatesService) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  @RequirePermissions(p.FINANCE_READ)
  @ApiOkResponse({ type: [MarketRateDto] })
  latest() {
    return this.rates.latest();
  }

  @Get('history')
  @Header('Cache-Control', 'private, no-store')
  @RequirePermissions(p.FINANCE_READ)
  @ApiOkResponse({ type: [MarketRateSnapshotDto] })
  history(@Query() query: MarketRateQueryDto) {
    return this.rates.history(query.symbol);
  }

  @Post('manual')
  @Header('Cache-Control', 'private, no-store')
  @RequirePermissions(p.FINANCE_READ, p.FINANCE_APPROVE)
  @ApiCreatedResponse({ type: MarketRateSnapshotDto })
  manual(@Body() dto: RecordMarketRateDto, @CurrentPrincipal() actor: AuthenticatedPrincipal) {
    return this.rates.recordManual(dto, actor.userId);
  }
}
