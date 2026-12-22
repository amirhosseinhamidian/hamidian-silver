import { Body, Controller, ForbiddenException, Get, Header, Post, Query } from '@nestjs/common';
import { ApiCreatedResponse, ApiOkResponse } from '@nestjs/swagger';
import { CurrentPrincipal } from '../auth/current-principal.decorator';
import type { AuthenticatedPrincipal } from '../authorization/authorization.types';
import { RequirePermissions } from '../authorization/permissions.decorator';
import { PERMISSION_CODES as p } from '../authorization/rbac.constants';
import {
  FinanceDashboardDto,
  AccountingPeriodAllocationDto,
  AccountingPeriodChangeDto,
  AccountingPeriodCloseDto,
  AccountingPeriodEntryDto,
  AccountingPeriodEntryResultDto,
  AccountingPeriodHistoryDto,
  AccountingPeriodMonthDto,
  AccountingPeriodMutationResultDto,
  AccountingPeriodReportDto,
  AccountingPeriodReportQueryDto,
  AccountingPeriodReviewDto,
  AccountingPeriodStateDto,
} from './dto/period-accounting.dto';
import { PeriodAccountingService } from './period-accounting.service';

@Controller('finance/period-accounting')
export class PeriodAccountingController {
  constructor(private readonly periods: PeriodAccountingService) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  @RequirePermissions(p.FINANCE_READ)
  @ApiOkResponse({ type: AccountingPeriodStateDto })
  month(@Query() dto: AccountingPeriodMonthDto) {
    return this.periods.month(dto.month);
  }

  @Get('report')
  @Header('Cache-Control', 'private, no-store')
  @RequirePermissions(p.FINANCE_READ)
  @ApiOkResponse({ type: AccountingPeriodReportDto })
  report(@Query() dto: AccountingPeriodReportQueryDto) {
    return this.periods.report(dto);
  }

  @Get('dashboard')
  @Header('Cache-Control', 'private, no-store')
  @RequirePermissions(p.FINANCE_READ)
  @ApiOkResponse({ type: FinanceDashboardDto })
  dashboard(@Query() dto: AccountingPeriodReportQueryDto) {
    return this.periods.dashboard(dto);
  }

  @Get('history')
  @Header('Cache-Control', 'private, no-store')
  @RequirePermissions(p.FINANCE_READ, p.FINANCE_DOCUMENTS_READ)
  @ApiOkResponse({ type: AccountingPeriodHistoryDto })
  history(@Query() dto: AccountingPeriodMonthDto) {
    return this.periods.history(dto.month);
  }

  @Post('review')
  @RequirePermissions(p.FINANCE_READ, p.FINANCE_APPROVE)
  @ApiCreatedResponse({ type: AccountingPeriodMutationResultDto })
  review(
    @Body() dto: AccountingPeriodReviewDto,
    @CurrentPrincipal() actor: AuthenticatedPrincipal,
  ) {
    return this.periods.review(dto, actor.userId);
  }

  @Post('allocate')
  @RequirePermissions(p.FINANCE_READ, p.FINANCE_APPROVE)
  @ApiCreatedResponse({ type: AccountingPeriodMutationResultDto })
  allocate(
    @Body() dto: AccountingPeriodAllocationDto,
    @CurrentPrincipal() actor: AuthenticatedPrincipal,
  ) {
    return this.periods.allocation(dto, actor.userId);
  }

  @Post('close')
  @RequirePermissions(p.FINANCE_READ, p.FINANCE_APPROVE)
  @ApiCreatedResponse({ type: AccountingPeriodMutationResultDto })
  close(@Body() dto: AccountingPeriodCloseDto, @CurrentPrincipal() actor: AuthenticatedPrincipal) {
    return this.periods.close(dto, actor.userId);
  }

  @Post('reopen')
  @RequirePermissions(p.FINANCE_READ, p.FINANCE_APPROVE, p.FINANCE_CORRECT)
  @ApiCreatedResponse({ type: AccountingPeriodMutationResultDto })
  reopen(
    @Body() dto: AccountingPeriodChangeDto,
    @CurrentPrincipal() actor: AuthenticatedPrincipal,
  ) {
    return this.periods.reopen(dto, actor.userId);
  }

  @Post('entries')
  @RequirePermissions(p.FINANCE_READ, p.FINANCE_APPROVE, p.FINANCE_RECORD)
  @ApiCreatedResponse({ type: AccountingPeriodEntryResultDto })
  entry(@Body() dto: AccountingPeriodEntryDto, @CurrentPrincipal() actor: AuthenticatedPrincipal) {
    if (
      (dto.originalPeriodDay || dto.amountToman.startsWith('-')) &&
      !actor.permissionCodes.includes(p.FINANCE_CORRECT)
    ) {
      throw new ForbiddenException('Financial correction permission is required.');
    }
    return this.periods.entry(dto, actor.userId);
  }
}
