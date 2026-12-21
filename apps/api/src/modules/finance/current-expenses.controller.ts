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
  CorrectCurrentExpenseDto,
  CreateCurrentExpenseDto,
  CreateExpenseCategoryDto,
  CurrentExpenseDetailDto,
  CurrentExpenseDto,
  CurrentExpenseListDto,
  CurrentExpenseRangeDto,
  CurrentExpenseReportRowDto,
  ExpenseCategoryDto,
  ExpenseRemindersDto,
  ExpenseRemindersQueryDto,
  ListCurrentExpensesDto,
  UpdateExpenseCategoryDto,
} from './dto/current-expense.dto';
import { CurrentExpensesService } from './current-expenses.service';
import { ExpenseCategoriesService } from './expense-categories.service';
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

@Controller('finance/current-expenses')
export class CurrentExpensesController {
  constructor(
    private readonly expenses: CurrentExpensesService,
    private readonly categories: ExpenseCategoriesService,
    private readonly documents: FinanceDocumentsService,
  ) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  @RequirePermissions(permission.FINANCE_READ)
  @ApiOkResponse({ type: CurrentExpenseListDto })
  list(@Query() query: ListCurrentExpensesDto) {
    return this.expenses.list(query);
  }

  @Get('report')
  @Header('Cache-Control', 'private, no-store')
  @RequirePermissions(permission.FINANCE_READ)
  @ApiOkResponse({ type: CurrentExpenseReportRowDto, isArray: true })
  report(@Query() query: CurrentExpenseRangeDto) {
    return this.expenses.report(query);
  }

  @Get('reminders')
  @Header('Cache-Control', 'private, no-store')
  @RequirePermissions(permission.FINANCE_READ)
  @ApiOkResponse({ type: ExpenseRemindersDto })
  reminders(@Query() query: ExpenseRemindersQueryDto) {
    return this.expenses.reminders(query.page);
  }

  @Get('categories')
  @Header('Cache-Control', 'private, no-store')
  @RequirePermissions(permission.FINANCE_READ)
  @ApiOkResponse({ type: ExpenseCategoryDto, isArray: true })
  listCategories() {
    return this.categories.list();
  }

  @Post('categories')
  @RequirePermissions(permission.FINANCE_READ, permission.FINANCE_WRITE)
  @ApiCreatedResponse({ type: ExpenseCategoryDto })
  createCategory(@Body() dto: CreateExpenseCategoryDto) {
    return this.categories.create(dto);
  }

  @Patch('categories/:id')
  @RequirePermissions(permission.FINANCE_READ, permission.FINANCE_WRITE)
  @ApiOkResponse({ type: ExpenseCategoryDto })
  updateCategory(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateExpenseCategoryDto) {
    return this.categories.update(id, dto);
  }

  @Get(':id')
  @Header('Cache-Control', 'private, no-store')
  @RequirePermissions(permission.FINANCE_READ)
  @ApiOkResponse({ type: CurrentExpenseDetailDto })
  detail(@Param('id', ParseUUIDPipe) id: string) {
    return this.expenses.detail(id);
  }

  @Post()
  @RequirePermissions(permission.FINANCE_READ, permission.FINANCE_RECORD)
  @ApiCreatedResponse({ type: CurrentExpenseDto })
  create(@Body() dto: CreateCurrentExpenseDto, @CurrentPrincipal() actor: AuthenticatedPrincipal) {
    return this.expenses.create(dto, actor);
  }

  @Patch(':id')
  @RequirePermissions(permission.FINANCE_READ, permission.FINANCE_CORRECT)
  @ApiOkResponse({ type: CurrentExpenseDto })
  correct(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CorrectCurrentExpenseDto,
    @CurrentPrincipal() actor: AuthenticatedPrincipal,
  ) {
    return this.expenses.correct(id, dto, actor);
  }

  @Get(':id/documents')
  @Header('Cache-Control', 'private, no-store')
  @RequirePermissions(permission.FINANCE_READ, permission.FINANCE_DOCUMENTS_READ)
  @ApiOkResponse({ type: FinanceDocumentDto, isArray: true })
  listDocuments(@Param('id', ParseUUIDPipe) id: string) {
    return this.documents.listCurrentExpenseDocuments(id);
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
    @UploadedFiles() files: Parameters<FinanceDocumentsService['attachToCurrentExpense']>[2] = [],
  ) {
    return this.documents.attachToCurrentExpense(id, actor.userId, files);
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
      await this.documents.downloadCurrentExpenseDocument(id, documentId),
      response,
    );
  }
}
