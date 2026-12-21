import { Controller, Get, Header, Query } from '@nestjs/common';
import { ApiOkResponse } from '@nestjs/swagger';
import { RequirePermissions } from '../authorization/permissions.decorator';
import { PERMISSION_CODES } from '../authorization/rbac.constants';
import {
  ShipmentTrackingQueryDto,
  ShipmentTrackingViewDto,
} from './dto/shipment-tracking-view.dto';
import { ShipmentTrackingViewService } from './shipment-tracking-view.service';

@Controller('shipping/tracking')
export class ShipmentTrackingViewController {
  constructor(private readonly trackingView: ShipmentTrackingViewService) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  @RequirePermissions(PERMISSION_CODES.ORDERS_READ)
  @ApiOkResponse({ type: ShipmentTrackingViewDto })
  list(@Query() query: ShipmentTrackingQueryDto) {
    return this.trackingView.list(query);
  }
}
