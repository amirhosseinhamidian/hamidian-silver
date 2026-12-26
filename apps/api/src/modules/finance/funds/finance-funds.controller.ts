import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Header,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import { ApiCreatedResponse, ApiOkResponse } from '@nestjs/swagger';
import { CurrentPrincipal } from '../../auth/current-principal.decorator';
import type { AuthenticatedPrincipal } from '../../authorization/authorization.types';
import { RequirePermissions } from '../../authorization/permissions.decorator';
import { PERMISSION_CODES as p, ROLE_CODES } from '../../authorization/rbac.constants';
import {
  ArchiveFinanceFundDto,
  CreateFinanceFundDto,
  FinanceFundDto,
  FinanceFundsPageDto,
  FinanceFundsQueryDto,
} from './finance-funds.dto';
import { FinanceFundsService } from './finance-funds.service';

import { FundAllocationsService } from './fund-allocations.service';
import {
  ApproveFundAllocationDto,
  FundAllocationApprovalDto,
  FundAllocationPreviewDto,
  FundAllocationQueryDto,
  SetFundAllocationRuleDto,
} from './fund-allocations.dto';

import { FundOverviewService } from './fund-overview.service';
import {
  FundHistoryPageDto,
  FundHistoryQueryDto,
  FundOverviewDto,
  FundOverviewQueryDto,
} from './fund-overview.dto';

@Controller('finance/funds')
export class FinanceFundsController {
  constructor(
    private readonly funds: FinanceFundsService,
    private readonly allocations: FundAllocationsService,
    private readonly overview: FundOverviewService,
  ) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  @RequirePermissions(p.FINANCE_READ)
  @ApiOkResponse({ type: FinanceFundsPageDto })
  list(@Query() query: FinanceFundsQueryDto) {
    return this.funds.list(query);
  }

  @Get('overview')
  @Header('Cache-Control', 'private, no-store')
  @RequirePermissions(p.FINANCE_READ)
  @ApiOkResponse({ type: FundOverviewDto })
  overviewSummary(@Query() query: FundOverviewQueryDto) {
    return this.overview.overview(query);
  }

  @Get('history')
  @Header('Cache-Control', 'private, no-store')
  @RequirePermissions(p.FINANCE_READ)
  @ApiOkResponse({ type: FundHistoryPageDto })
  history(@Query() query: FundHistoryQueryDto) {
    return this.overview.history(query);
  }

  @Get('allocations')
  @Header('Cache-Control', 'private, no-store')
  @RequirePermissions(p.FINANCE_READ)
  @ApiOkResponse({ type: FundAllocationPreviewDto })
  previewAllocation(@Query() query: FundAllocationQueryDto) {
    return this.allocations.preview(query);
  }

  @Post('allocations/approve')
  @RequirePermissions(p.FINANCE_READ, p.FINANCE_APPROVE)
  @ApiCreatedResponse({ type: FundAllocationApprovalDto })
  approveAllocation(
    @Body() dto: ApproveFundAllocationDto,
    @CurrentPrincipal() actor: AuthenticatedPrincipal,
  ) {
    if (!actor.roleCodes.includes(ROLE_CODES.MANAGER))
      throw new ForbiddenException('تأیید تخصیص سود فقط در اختیار مدیر است.');
    return this.allocations.approve(dto, actor.userId);
  }

  @Post(':id/allocation-rule')
  @RequirePermissions(p.FINANCE_READ, p.FINANCE_APPROVE)
  @ApiCreatedResponse({ type: FinanceFundDto })
  setAllocationRule(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SetFundAllocationRuleDto,
    @CurrentPrincipal() actor: AuthenticatedPrincipal,
  ) {
    return this.allocations.setRule(id.toLowerCase(), dto, actor.userId);
  }

  @Get(':id')
  @Header('Cache-Control', 'private, no-store')
  @RequirePermissions(p.FINANCE_READ)
  @ApiOkResponse({ type: FinanceFundDto })
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.funds.get(id);
  }

  @Post()
  @RequirePermissions(p.FINANCE_READ, p.FINANCE_APPROVE)
  @ApiCreatedResponse({ type: FinanceFundDto })
  create(@Body() dto: CreateFinanceFundDto, @CurrentPrincipal() actor: AuthenticatedPrincipal) {
    return this.funds.create(dto, actor);
  }

  @Post(':id/archive')
  @RequirePermissions(p.FINANCE_READ, p.FINANCE_APPROVE)
  @ApiCreatedResponse({ type: FinanceFundDto })
  archive(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ArchiveFinanceFundDto,
    @CurrentPrincipal() actor: AuthenticatedPrincipal,
  ) {
    return this.funds.archive(id, dto.reason, actor.userId);
  }
}
