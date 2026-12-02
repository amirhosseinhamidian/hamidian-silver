import { Controller, Get, Header, Query } from '@nestjs/common';
import { ApiOkResponse } from '@nestjs/swagger';
import { CurrentPrincipal } from '../auth/current-principal.decorator';
import type { AuthenticatedPrincipal } from '../authorization/authorization.types';
import { RequirePermissions } from '../authorization/permissions.decorator';
import { PERMISSION_CODES } from '../authorization/rbac.constants';
import {
  WalletDashboardDto,
  WalletLoyaltyReportDto,
  WalletLoyaltyReportQueryDto,
  WalletMaintenanceQueryDto,
  WalletMaintenanceReportDto,
  WalletOperationsQueryDto,
  WalletOperationsReportDto,
} from './dto/wallet-maintenance.dto';
import { WalletMaintenanceReportService } from './wallet-maintenance-report.service';

@Controller({ path: 'wallet/admin/maintenance', version: '1' })
export class WalletMaintenanceController {
  constructor(private readonly maintenance: WalletMaintenanceReportService) {}

  @Get('report')
  @Header('Cache-Control', 'private, no-store')
  @RequirePermissions(PERMISSION_CODES.FINANCE_READ)
  @ApiOkResponse({ type: WalletMaintenanceReportDto })
  report(@Query() query: WalletMaintenanceQueryDto) {
    return this.maintenance.report(query.page ?? 1, query.status ?? 'open');
  }

  @Get('dashboard')
  @Header('Cache-Control', 'private, no-store')
  @RequirePermissions(PERMISSION_CODES.FINANCE_READ)
  @ApiOkResponse({ type: WalletDashboardDto })
  dashboard() {
    return this.maintenance.dashboard();
  }

  @Get('operations')
  @Header('Cache-Control', 'private, no-store')
  @RequirePermissions(PERMISSION_CODES.FINANCE_READ)
  @ApiOkResponse({ type: WalletOperationsReportDto })
  operations(@Query() query: WalletOperationsQueryDto) {
    return this.maintenance.operations(query.days ?? 7, query.page ?? 1);
  }

  @Get('loyalty-report')
  @Header('Cache-Control', 'private, no-store')
  @RequirePermissions(PERMISSION_CODES.FINANCE_READ)
  @ApiOkResponse({ type: WalletLoyaltyReportDto })
  loyaltyReport(
    @Query() query: WalletLoyaltyReportQueryDto,
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
  ) {
    return this.maintenance.loyaltyReport(
      query,
      principal.permissionCodes.includes(PERMISSION_CODES.ORDERS_READ),
    );
  }
}
