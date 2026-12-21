import { Body, Controller, Get, Header, Patch, Query } from '@nestjs/common';
import { ApiOkResponse } from '@nestjs/swagger';
import { CurrentPrincipal } from '../auth/current-principal.decorator';
import type { AuthenticatedPrincipal } from '../authorization/authorization.types';
import { RequirePermissions } from '../authorization/permissions.decorator';
import { PERMISSION_CODES } from '../authorization/rbac.constants';
import {
  ConfirmOrderSupplyDto,
  OrderCompletionQueryDto,
  OrderCompletionQueueDto,
  OrderSupplyResultDto,
  ReportOrderSupplyIssueDto,
} from './dto/order-completion.dto';
import { OrderCompletionService } from './order-completion.service';

@Controller('operations/orders/completion')
export class OrderCompletionController {
  constructor(private readonly completion: OrderCompletionService) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  @RequirePermissions(PERMISSION_CODES.ORDERS_READ)
  @ApiOkResponse({ type: OrderCompletionQueueDto })
  list(@Query() query: OrderCompletionQueryDto) {
    return this.completion.list(query);
  }

  @Patch('supply')
  @RequirePermissions(PERMISSION_CODES.ORDERS_READ, PERMISSION_CODES.ORDERS_STATUS_WRITE)
  @ApiOkResponse({ type: OrderSupplyResultDto })
  confirm(
    @Body() dto: ConfirmOrderSupplyDto,
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
  ) {
    return this.completion.confirm(dto, principal);
  }

  @Patch('issue')
  @RequirePermissions(PERMISSION_CODES.ORDERS_READ, PERMISSION_CODES.ORDERS_STATUS_WRITE)
  @ApiOkResponse({ type: OrderSupplyResultDto })
  issue(
    @Body() dto: ReportOrderSupplyIssueDto,
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
  ) {
    return this.completion.issue(dto, principal);
  }
}
