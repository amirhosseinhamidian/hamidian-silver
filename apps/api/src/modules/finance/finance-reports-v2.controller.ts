import {
  Controller,
  Get,
  Header,
  Param,
  ParseUUIDPipe,
  Query,
  Res,
  StreamableFile,
} from '@nestjs/common';
import { ApiOkResponse, ApiProduces } from '@nestjs/swagger';
import type { Response } from 'express';
import { CurrentPrincipal } from '../auth/current-principal.decorator';
import type { AuthenticatedPrincipal } from '../authorization/authorization.types';
import { RequirePermissions } from '../authorization/permissions.decorator';
import { PERMISSION_CODES as p } from '../authorization/rbac.constants';
import {
  FinanceDocumentPackageQueryDto,
  FinanceReportCashDto,
  FinanceReportDocumentsDto,
  FinanceReportDocumentsQueryDto,
  FinanceReportExportQueryDto,
  FinanceReportLedgerDto,
  FinanceReportLedgerPageDto,
  FinanceReportPerformanceDto,
  FinanceReportsPageQueryDto,
  FinanceReportsRangeDto,
} from './dto/finance-reports-v2.dto';
import {
  SupplierTransferReportRowDto,
  SupplierTransferRangeDto,
} from './dto/supplier-transfer.dto';
import { FinanceReportsV2Service } from './finance-reports-v2.service';
import { SupplierTransfersService } from './supplier-transfers.service';

const excel = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

@Controller('finance/reports-v2')
export class FinanceReportsV2Controller {
  constructor(
    private readonly reports: FinanceReportsV2Service,
    private readonly suppliers: SupplierTransfersService,
  ) {}

  @Get('performance')
  @Header('Cache-Control', 'private, no-store')
  @RequirePermissions(p.FINANCE_READ)
  @ApiOkResponse({ type: FinanceReportPerformanceDto })
  performance(@Query() query: FinanceReportsRangeDto) {
    return this.reports.performance(query);
  }

  @Get('cash')
  @Header('Cache-Control', 'private, no-store')
  @RequirePermissions(p.FINANCE_READ)
  @ApiOkResponse({ type: FinanceReportCashDto })
  cash(@Query() query: FinanceReportsPageQueryDto) {
    return this.reports.cash(query);
  }

  @Get('suppliers')
  @Header('Cache-Control', 'private, no-store')
  @RequirePermissions(p.FINANCE_READ)
  @ApiOkResponse({ type: [SupplierTransferReportRowDto] })
  supplierReport(@Query() query: SupplierTransferRangeDto) {
    return this.suppliers.report(query);
  }

  @Get('documents')
  @Header('Cache-Control', 'private, no-store')
  @RequirePermissions(p.FINANCE_READ, p.FINANCE_DOCUMENTS_READ)
  @ApiOkResponse({ type: FinanceReportDocumentsDto })
  documents(
    @Query() query: FinanceReportDocumentsQueryDto,
    @CurrentPrincipal() actor: AuthenticatedPrincipal,
  ) {
    return this.reports.documents(query, actor.permissionCodes.includes(p.ORDERS_READ));
  }

  @Get('ledger')
  @Header('Cache-Control', 'private, no-store')
  @RequirePermissions(p.FINANCE_READ, p.FINANCE_DOCUMENTS_READ)
  @ApiOkResponse({ type: FinanceReportLedgerPageDto })
  ledgerIndex(@Query() query: FinanceReportsPageQueryDto) {
    return this.reports.ledger(query);
  }

  @Get('ledger/:id')
  @Header('Cache-Control', 'private, no-store')
  @RequirePermissions(p.FINANCE_READ, p.FINANCE_DOCUMENTS_READ)
  @ApiOkResponse({ type: FinanceReportLedgerDto })
  ledger(@Param('id', ParseUUIDPipe) id: string) {
    return this.reports.ledgerDetail(id);
  }

  @Get('export')
  @RequirePermissions(p.FINANCE_READ, p.FINANCE_EXPORT)
  @ApiProduces(excel, 'application/pdf')
  @ApiOkResponse({ schema: { type: 'string', format: 'binary' } })
  async exportReport(
    @Query() query: FinanceReportExportQueryDto,
    @Res({ passthrough: true }) response: Response,
  ) {
    const data = await this.reports.exportReport(query);
    return download(
      data,
      query.format === 'xlsx' ? excel : 'application/pdf',
      `finance-${query.report}-${query.from}-${query.to}.${query.format}`,
      response,
    );
  }

  @Get('package')
  @RequirePermissions(p.FINANCE_READ, p.FINANCE_EXPORT, p.FINANCE_DOCUMENTS_READ)
  @ApiProduces('application/zip')
  @ApiOkResponse({ schema: { type: 'string', format: 'binary' } })
  async documentPackage(
    @Query() query: FinanceDocumentPackageQueryDto,
    @CurrentPrincipal() actor: AuthenticatedPrincipal,
    @Res({ passthrough: true }) response: Response,
  ) {
    const data = await this.reports.exportDocuments(
      query,
      actor.permissionCodes.includes(p.ORDERS_READ),
    );
    return download(
      data,
      'application/zip',
      `finance-documents-${query.from}-${query.to}.zip`,
      response,
    );
  }
}

function download(data: Buffer, type: string, name: string, response: Response) {
  response.set({
    'Cache-Control': 'private, no-store',
    'Content-Security-Policy': "default-src 'none'; sandbox",
    'X-Content-Type-Options': 'nosniff',
  });
  return new StreamableFile(data, {
    type,
    disposition: `attachment; filename="${name}"`,
    length: data.length,
  });
}
