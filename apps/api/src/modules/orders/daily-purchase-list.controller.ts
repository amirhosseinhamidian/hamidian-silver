import { Controller, Get, Header, Query } from '@nestjs/common';
import { ApiOkResponse } from '@nestjs/swagger';
import { RequirePermissions } from '../authorization/permissions.decorator';
import { PERMISSION_CODES } from '../authorization/rbac.constants';
import { DailyPurchaseListDto, DailyPurchaseQueryDto } from './dto/daily-purchase-list.dto';
import { DailyPurchaseListService } from './daily-purchase-list.service';

@Controller('operations/orders/purchase-list')
export class DailyPurchaseListController {
  constructor(private readonly purchase: DailyPurchaseListService) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  @RequirePermissions(PERMISSION_CODES.ORDERS_READ)
  @ApiOkResponse({ type: DailyPurchaseListDto })
  list(@Query() query: DailyPurchaseQueryDto) {
    return this.purchase.list(query);
  }
}
