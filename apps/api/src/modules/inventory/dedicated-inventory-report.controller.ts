import { Body, Controller, Get, Header, Patch, Query } from '@nestjs/common';
import { ApiOkResponse } from '@nestjs/swagger';
import { CurrentPrincipal } from '../auth/current-principal.decorator';
import type { AuthenticatedPrincipal } from '../authorization/authorization.types';
import { RequirePermissions } from '../authorization/permissions.decorator';
import { PERMISSION_CODES as permissions } from '../authorization/rbac.constants';
import { DedicatedInventoryReportService } from './dedicated-inventory-report.service';
import {
  DedicatedStockActivityPageDto,
  DedicatedStockActivityQueryDto,
  DedicatedStockGoalDto,
  DedicatedStockPerformanceDto,
  DedicatedStockPerformanceQueryDto,
  DedicatedStockSummaryDto,
  SetDedicatedStockGoalDto,
} from './dto/dedicated-inventory-report.dto';

@Controller('inventory/dedicated')
@RequirePermissions(permissions.INVENTORY_READ)
export class DedicatedInventoryReportController {
  constructor(private readonly reports: DedicatedInventoryReportService) {}

  @Get('summary')
  @Header('Cache-Control', 'private, no-store')
  @ApiOkResponse({ type: DedicatedStockSummaryDto })
  summary() {
    return this.reports.summary();
  }

  @Patch('goal')
  @RequirePermissions(permissions.INVENTORY_READ, permissions.INVENTORY_WRITE)
  @ApiOkResponse({ type: DedicatedStockGoalDto })
  goal(@Body() dto: SetDedicatedStockGoalDto, @CurrentPrincipal() actor: AuthenticatedPrincipal) {
    return this.reports.setGoal(dto, actor.userId);
  }

  @Get('activity')
  @Header('Cache-Control', 'private, no-store')
  @ApiOkResponse({ type: DedicatedStockActivityPageDto })
  activity(@Query() query: DedicatedStockActivityQueryDto) {
    return this.reports.activity(query);
  }

  @Get('performance')
  @Header('Cache-Control', 'private, no-store')
  @RequirePermissions(permissions.INVENTORY_READ, permissions.FINANCE_READ)
  @ApiOkResponse({ type: DedicatedStockPerformanceDto })
  performance(@Query() query: DedicatedStockPerformanceQueryDto) {
    return this.reports.performance(query);
  }
}
