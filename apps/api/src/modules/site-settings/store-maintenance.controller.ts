import { Body, Controller, ForbiddenException, Get, Header, Put } from '@nestjs/common';
import { ApiOkResponse } from '@nestjs/swagger';
import { CurrentPrincipal } from '../auth/current-principal.decorator';
import { Public } from '../auth/public.decorator';
import type { AuthenticatedPrincipal } from '../authorization/authorization.types';
import { PERMISSION_CODES, ROLE_CODES } from '../authorization/rbac.constants';
import { RequirePermissions } from '../authorization/permissions.decorator';
import {
  AdminStoreMaintenanceDto,
  PublicStoreMaintenanceDto,
  UpdateStoreMaintenanceDto,
} from './dto/store-maintenance.dto';
import { StoreMaintenanceService } from './store-maintenance.service';

@Controller({ path: 'site-settings', version: '1' })
export class StoreMaintenanceController {
  constructor(private readonly maintenance: StoreMaintenanceService) {}

  @Public()
  @Get('public/maintenance')
  @Header('Cache-Control', 'no-store')
  @ApiOkResponse({ type: PublicStoreMaintenanceDto })
  publicStatus() {
    return this.maintenance.publicStatus();
  }

  @Get('maintenance')
  @Header('Cache-Control', 'private, no-store')
  @RequirePermissions(PERMISSION_CODES.SETTINGS_READ)
  @ApiOkResponse({ type: AdminStoreMaintenanceDto })
  adminStatus(@CurrentPrincipal() principal: AuthenticatedPrincipal) {
    this.requireManager(principal);
    return this.maintenance.adminStatus();
  }

  @Put('maintenance')
  @Header('Cache-Control', 'private, no-store')
  @RequirePermissions(PERMISSION_CODES.SETTINGS_READ, PERMISSION_CODES.SETTINGS_WRITE)
  @ApiOkResponse({ type: AdminStoreMaintenanceDto })
  update(
    @Body() dto: UpdateStoreMaintenanceDto,
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
  ) {
    this.requireManager(principal);
    return this.maintenance.update(dto, principal.userId);
  }

  private requireManager(principal: AuthenticatedPrincipal) {
    if (!principal.roleCodes.includes(ROLE_CODES.MANAGER)) {
      throw new ForbiddenException('تنظیمات تعمیرات فقط در اختیار مدیر است.');
    }
  }
}
