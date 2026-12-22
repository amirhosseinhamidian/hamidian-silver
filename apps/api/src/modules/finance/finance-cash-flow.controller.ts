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
  Res,
  BadRequestException,
} from '@nestjs/common';
import { ApiCreatedResponse, ApiOkResponse, ApiProduces, ApiProperty } from '@nestjs/swagger';
import type { Response } from 'express';
import { CurrentPrincipal } from '../auth/current-principal.decorator';
import type { AuthenticatedPrincipal } from '../authorization/authorization.types';
import { RequirePermissions } from '../authorization/permissions.decorator';
import { PERMISSION_CODES as permission } from '../authorization/rbac.constants';
import {
  CorrectManualMovementDto,
  CreateManualMovementDto,
  FinanceCashListQueryDto,
  FinanceCashRangeDto,
  FinanceFlowListDto,
  FinanceFlowReportRowDto,
  ManualDetailDto,
  ManualMovementDto,
  VoidManualMovementDto,
} from './dto/finance-cash-flow.dto';
import { FinanceCashFlowService, type CashDocumentSource } from './finance-cash-flow.service';
import { FinanceDocumentDto, streamFinanceDocument } from './finance-documents.controller';
import { FinanceManualMovementsService } from './finance-manual-movements.service';

class FinanceReviewCountsDto {
  @ApiProperty()
  reconciliations!: number;
  @ApiProperty()
  receipts!: number;
  @ApiProperty()
  recovery!: number;
}

@Controller('finance/cash-flow')
export class FinanceCashFlowController {
  constructor(
    private readonly flows: FinanceCashFlowService,
    private readonly manual: FinanceManualMovementsService,
  ) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  @RequirePermissions(permission.FINANCE_READ)
  @ApiOkResponse({ type: FinanceFlowListDto })
  list(@Query() query: FinanceCashListQueryDto) {
    return this.flows.list(query);
  }

  @Get('report')
  @Header('Cache-Control', 'private, no-store')
  @RequirePermissions(permission.FINANCE_READ)
  @ApiOkResponse({ type: FinanceFlowReportRowDto, isArray: true })
  report(@Query() query: FinanceCashRangeDto) {
    return this.flows.report(query);
  }

  @Get('review-counts')
  @Header('Cache-Control', 'private, no-store')
  @RequirePermissions(permission.FINANCE_READ)
  @ApiOkResponse({ type: FinanceReviewCountsDto })
  counts() {
    return this.flows.counts();
  }

  @Get('manual/:id')
  @Header('Cache-Control', 'private, no-store')
  @RequirePermissions(permission.FINANCE_READ)
  @ApiOkResponse({ type: ManualDetailDto })
  detail(@Param('id', ParseUUIDPipe) id: string) {
    return this.manual.detail(id);
  }

  @Post('manual')
  @RequirePermissions(permission.FINANCE_READ, permission.FINANCE_RECORD)
  @ApiCreatedResponse({ type: ManualMovementDto })
  create(@Body() dto: CreateManualMovementDto, @CurrentPrincipal() actor: AuthenticatedPrincipal) {
    return this.manual.create(dto, actor);
  }

  @Patch('manual/:id')
  @RequirePermissions(permission.FINANCE_READ, permission.FINANCE_CORRECT)
  @ApiOkResponse({ type: ManualMovementDto })
  correct(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CorrectManualMovementDto,
    @CurrentPrincipal() actor: AuthenticatedPrincipal,
  ) {
    return this.manual.correct(id, dto, actor);
  }

  @Post('manual/:id/void')
  @RequirePermissions(permission.FINANCE_READ, permission.FINANCE_VOID)
  @ApiCreatedResponse({ type: ManualMovementDto })
  voidMovement(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: VoidManualMovementDto,
    @CurrentPrincipal() actor: AuthenticatedPrincipal,
  ) {
    return this.manual.void(id, dto, actor);
  }

  @Get('documents/:source/:id')
  @Header('Cache-Control', 'private, no-store')
  @RequirePermissions(permission.FINANCE_READ, permission.FINANCE_DOCUMENTS_READ)
  @ApiOkResponse({ type: FinanceDocumentDto, isArray: true })
  documents(@Param('source') source: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.flows.listDocuments(documentSource(source), id);
  }

  @Get('documents/:source/:id/:documentId')
  @RequirePermissions(permission.FINANCE_READ, permission.FINANCE_DOCUMENTS_READ)
  @ApiProduces('application/octet-stream')
  @ApiOkResponse({ schema: { type: 'string', format: 'binary' } })
  async download(
    @Param('source') source: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('documentId', ParseUUIDPipe) documentId: string,
    @Res({ passthrough: true }) response: Response,
  ) {
    return streamFinanceDocument(
      await this.flows.download(documentSource(source), id, documentId),
      response,
    );
  }
}

function documentSource(value: string): CashDocumentSource {
  if (
    value === 'supplier' ||
    value === 'supplier-return' ||
    value === 'plating' ||
    value === 'expense' ||
    value === 'journal' ||
    value === 'refund-payout'
  )
    return value;
  throw new BadRequestException('This movement does not support financial documents.');
}
