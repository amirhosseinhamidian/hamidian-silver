import {
  Body,
  Controller,
  Get,
  Header,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiCreatedResponse, ApiOkResponse } from '@nestjs/swagger';
import { CurrentPrincipal } from '../auth/current-principal.decorator';
import type { AuthenticatedPrincipal } from '../authorization/authorization.types';
import { RequirePermissions } from '../authorization/permissions.decorator';
import { PERMISSION_CODES as permissions } from '../authorization/rbac.constants';
import { DedicatedInventoryService } from './dedicated-inventory.service';
import {
  DedicatedInventoryPageQueryDto,
  DedicatedInventoryQueryDto,
  DedicatedLotsPageDto,
  DedicatedMovementDto,
  DedicatedMovementsPageDto,
  DedicatedPreferenceDto,
  DedicatedStockPageDto,
  RecordDedicatedMovementDto,
  SetDedicatedPreferenceDto,
} from './dto/dedicated-inventory.dto';

@Controller('inventory/dedicated')
@RequirePermissions(permissions.INVENTORY_READ)
export class DedicatedInventoryController {
  constructor(private readonly inventory: DedicatedInventoryService) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  @ApiOkResponse({ type: DedicatedStockPageDto })
  list(@Query() query: DedicatedInventoryQueryDto) {
    return this.inventory.list(query);
  }

  @Get('variants/:variantId/lots')
  @Header('Cache-Control', 'private, no-store')
  @ApiOkResponse({ type: DedicatedLotsPageDto })
  lots(
    @Param('variantId', ParseUUIDPipe) variantId: string,
    @Query() query: DedicatedInventoryPageQueryDto,
  ) {
    return this.inventory.lots(variantId, query);
  }

  @Get('lots/:lotId/movements')
  @Header('Cache-Control', 'private, no-store')
  @ApiOkResponse({ type: DedicatedMovementsPageDto })
  movements(
    @Param('lotId', ParseUUIDPipe) lotId: string,
    @Query() query: DedicatedInventoryPageQueryDto,
  ) {
    return this.inventory.movements(lotId, query);
  }

  @Post('movements')
  @RequirePermissions(permissions.INVENTORY_READ, permissions.INVENTORY_WRITE)
  @ApiCreatedResponse({ type: DedicatedMovementDto })
  record(
    @Body() dto: RecordDedicatedMovementDto,
    @CurrentPrincipal() actor: AuthenticatedPrincipal,
  ) {
    return this.inventory.record(dto, actor.userId);
  }

  @Patch('variants/:variantId/preference')
  @RequirePermissions(permissions.INVENTORY_READ, permissions.INVENTORY_WRITE)
  @ApiOkResponse({ type: DedicatedPreferenceDto })
  setPreference(
    @Param('variantId', ParseUUIDPipe) variantId: string,
    @Body() dto: SetDedicatedPreferenceDto,
  ) {
    return this.inventory.setPreference(variantId, dto);
  }
}
