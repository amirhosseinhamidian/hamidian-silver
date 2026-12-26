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
  UploadedFiles,
  UseInterceptors,
} from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import {
  ApiBody,
  ApiConsumes,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiProduces,
} from '@nestjs/swagger';
import type { Response } from 'express';
import { CurrentPrincipal } from '../auth/current-principal.decorator';
import type { AuthenticatedPrincipal } from '../authorization/authorization.types';
import { RequirePermissions } from '../authorization/permissions.decorator';
import { PERMISSION_CODES as permission } from '../authorization/rbac.constants';
import {
  CorrectPlatingExpenseDto,
  CreatePlatingExpenseDto,
  ListPlatingExpensesDto,
  PlatingExpenseDetailDto,
  PlatingExpenseDto,
  PlatingExpenseListDto,
  PlatingExpenseRangeDto,
  PlatingExpenseReportRowDto,
  VoidPlatingExpenseDto,
} from './dto/plating-expense.dto';
import {
  FinanceDocumentDto,
  FinanceDocumentsCreatedDto,
  streamFinanceDocument,
} from './finance-documents.controller';
import {
  FINANCE_DOCUMENT_BATCH_LIMIT,
  FINANCE_DOCUMENT_MAX_BYTES,
  FinanceDocumentsService,
} from './finance-documents.service';
import { PlatingExpensesService } from './plating-expenses.service';

@Controller('finance/plating-expenses')
export class PlatingExpensesController {
  constructor(
    private readonly expenses: PlatingExpensesService,
    private readonly documents: FinanceDocumentsService,
  ) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  @RequirePermissions(permission.FINANCE_READ)
  @ApiOkResponse({ type: PlatingExpenseListDto })
  list(@Query() query: ListPlatingExpensesDto) {
    return this.expenses.list(query);
  }

  @Get('report')
  @Header('Cache-Control', 'private, no-store')
  @RequirePermissions(permission.FINANCE_READ)
  @ApiOkResponse({ type: PlatingExpenseReportRowDto, isArray: true })
  report(@Query() query: PlatingExpenseRangeDto) {
    return this.expenses.report(query);
  }

  @Get(':id')
  @Header('Cache-Control', 'private, no-store')
  @RequirePermissions(permission.FINANCE_READ)
  @ApiOkResponse({ type: PlatingExpenseDetailDto })
  detail(@Param('id', ParseUUIDPipe) id: string) {
    return this.expenses.detail(id);
  }

  @Post()
  @RequirePermissions(permission.FINANCE_READ, permission.FINANCE_RECORD)
  @ApiCreatedResponse({ type: PlatingExpenseDto })
  create(@Body() dto: CreatePlatingExpenseDto, @CurrentPrincipal() actor: AuthenticatedPrincipal) {
    return this.expenses.create(dto, actor);
  }

  @Patch(':id')
  @RequirePermissions(permission.FINANCE_READ, permission.FINANCE_CORRECT)
  @ApiOkResponse({ type: PlatingExpenseDto })
  correct(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CorrectPlatingExpenseDto,
    @CurrentPrincipal() actor: AuthenticatedPrincipal,
  ) {
    return this.expenses.correct(id, dto, actor);
  }

  @Post(':id/void')
  @RequirePermissions(permission.FINANCE_READ, permission.FINANCE_VOID)
  @ApiCreatedResponse({ type: PlatingExpenseDto })
  voidExpense(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: VoidPlatingExpenseDto,
    @CurrentPrincipal() actor: AuthenticatedPrincipal,
  ) {
    return this.expenses.void(id, dto, actor);
  }

  @Get(':id/documents')
  @Header('Cache-Control', 'private, no-store')
  @RequirePermissions(permission.FINANCE_READ, permission.FINANCE_DOCUMENTS_READ)
  @ApiOkResponse({ type: FinanceDocumentDto, isArray: true })
  listDocuments(@Param('id', ParseUUIDPipe) id: string) {
    return this.documents.listPlatingDocuments(id);
  }

  @Post(':id/documents')
  @RequirePermissions(permission.FINANCE_READ, permission.FINANCE_DOCUMENTS_WRITE)
  @UseInterceptors(
    FilesInterceptor('files', FINANCE_DOCUMENT_BATCH_LIMIT, {
      limits: {
        fileSize: FINANCE_DOCUMENT_MAX_BYTES,
        files: FINANCE_DOCUMENT_BATCH_LIMIT,
        fields: 0,
      },
    }),
  )
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['files'],
      properties: {
        files: { type: 'array', items: { type: 'string', format: 'binary' } },
      },
    },
  })
  @ApiCreatedResponse({ type: FinanceDocumentsCreatedDto })
  attach(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentPrincipal() actor: AuthenticatedPrincipal,
    @UploadedFiles() files: Parameters<FinanceDocumentsService['attachToPlatingExpense']>[2] = [],
  ) {
    return this.documents.attachToPlatingExpense(id, actor.userId, files);
  }

  @Get(':id/documents/:documentId')
  @RequirePermissions(permission.FINANCE_READ, permission.FINANCE_DOCUMENTS_READ)
  @ApiProduces('application/octet-stream')
  @ApiOkResponse({ schema: { type: 'string', format: 'binary' } })
  async download(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('documentId', ParseUUIDPipe) documentId: string,
    @Res({ passthrough: true }) response: Response,
  ) {
    return streamFinanceDocument(
      await this.documents.downloadPlatingDocument(id, documentId),
      response,
    );
  }
}
