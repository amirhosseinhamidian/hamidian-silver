import { Body, Controller, ForbiddenException, Get, Header, Post, Query } from '@nestjs/common';
import { ApiCreatedResponse, ApiOkResponse } from '@nestjs/swagger';
import { CurrentPrincipal } from '../auth/current-principal.decorator';
import type { AuthenticatedPrincipal } from '../authorization/authorization.types';
import { RequirePermissions } from '../authorization/permissions.decorator';
import { PERMISSION_CODES, ROLE_CODES } from '../authorization/rbac.constants';
import {
  AdjustFinanceOpeningDto,
  ConfirmFinanceOpeningDto,
  FinanceOpeningAdjustmentDto,
  FinanceOpeningPreviewDto,
  FinanceOpeningQueryDto,
  FinanceOpeningRecordDto,
  FinanceOpeningStatusDto,
  OpeningTransitionCandidatesDto,
  OpeningTransitionQueryDto,
  PreviewFinanceOpeningDto,
} from './dto/finance-opening.dto';
import { FinanceOpeningService } from './finance-opening.service';

@Controller('finance/opening')
export class FinanceOpeningController {
  constructor(private readonly opening: FinanceOpeningService) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  @RequirePermissions(PERMISSION_CODES.FINANCE_READ)
  @ApiOkResponse({ type: FinanceOpeningStatusDto })
  status(@Query() query: FinanceOpeningQueryDto) {
    return this.opening.status(query.day);
  }

  @Get('transition')
  @Header('Cache-Control', 'private, no-store')
  @RequirePermissions(PERMISSION_CODES.FINANCE_READ, PERMISSION_CODES.FINANCE_APPROVE)
  @ApiOkResponse({ type: OpeningTransitionCandidatesDto })
  transition(
    @Query() query: OpeningTransitionQueryDto,
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
  ) {
    assertManager(principal);
    return this.opening.transitionCandidates(query.day);
  }

  @Post('preview')
  @Header('Cache-Control', 'private, no-store')
  @RequirePermissions(PERMISSION_CODES.FINANCE_READ, PERMISSION_CODES.FINANCE_APPROVE)
  @ApiCreatedResponse({ type: FinanceOpeningPreviewDto })
  preview(
    @Body() dto: PreviewFinanceOpeningDto,
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
  ) {
    assertManager(principal);
    return this.opening.preview(dto, principal.userId);
  }

  @Post('confirm')
  @Header('Cache-Control', 'private, no-store')
  @RequirePermissions(PERMISSION_CODES.FINANCE_READ, PERMISSION_CODES.FINANCE_APPROVE)
  @ApiCreatedResponse({ type: FinanceOpeningRecordDto })
  confirm(
    @Body() dto: ConfirmFinanceOpeningDto,
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
  ) {
    assertManager(principal);
    return this.opening.confirm(dto.token, principal.userId);
  }

  @Post('adjustments')
  @Header('Cache-Control', 'private, no-store')
  @RequirePermissions(PERMISSION_CODES.FINANCE_READ, PERMISSION_CODES.FINANCE_CORRECT)
  @ApiCreatedResponse({ type: FinanceOpeningAdjustmentDto })
  adjust(
    @Body() dto: AdjustFinanceOpeningDto,
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
  ) {
    return this.opening.adjust(dto, principal.userId);
  }
}

function assertManager(principal: AuthenticatedPrincipal) {
  if (!principal.roleCodes.includes(ROLE_CODES.MANAGER)) {
    throw new ForbiddenException('تأیید افتتاحیه فقط در اختیار مدیر است.');
  }
}
