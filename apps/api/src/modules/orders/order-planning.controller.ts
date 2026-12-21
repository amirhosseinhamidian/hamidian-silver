import { Body, Controller, Get, Header, Patch, Query } from '@nestjs/common';
import { ApiOkResponse } from '@nestjs/swagger';
import { CurrentPrincipal } from '../auth/current-principal.decorator';
import type { AuthenticatedPrincipal } from '../authorization/authorization.types';
import { RequirePermissions } from '../authorization/permissions.decorator';
import { PERMISSION_CODES } from '../authorization/rbac.constants';
import {
  OrderPlanningCalendarDto,
  OrderPlanningQueryDto,
  OrderPlanningQueueDto,
  SaveOrderPlansDto,
  SaveOrderPlansResultDto,
} from './dto/order-planning.dto';
import { OrderPlanningService } from './order-planning.service';

@Controller('operations/orders/planning')
export class OrderPlanningController {
  constructor(private readonly planning: OrderPlanningService) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  @RequirePermissions(PERMISSION_CODES.ORDERS_READ)
  @ApiOkResponse({ type: OrderPlanningQueueDto })
  list(@Query() query: OrderPlanningQueryDto) {
    return this.planning.list(query);
  }

  @Patch()
  @RequirePermissions(PERMISSION_CODES.ORDERS_READ, PERMISSION_CODES.ORDERS_STATUS_WRITE)
  @ApiOkResponse({ type: SaveOrderPlansResultDto })
  save(@Body() dto: SaveOrderPlansDto, @CurrentPrincipal() principal: AuthenticatedPrincipal) {
    return this.planning.save(dto, principal.userId);
  }

  @Patch('calendar')
  @RequirePermissions(PERMISSION_CODES.ORDERS_READ, PERMISSION_CODES.SETTINGS_WRITE)
  @ApiOkResponse({ type: OrderPlanningCalendarDto })
  saveCalendar(@Body() dto: OrderPlanningCalendarDto) {
    return this.planning.saveCalendar(dto);
  }
}
