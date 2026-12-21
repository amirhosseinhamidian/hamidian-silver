import {
  Body,
  Controller,
  Get,
  Header,
  Param,
  ParseEnumPipe,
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
  ApiProperty,
} from '@nestjs/swagger';
import type { Response } from 'express';
import { SupplierDocumentCategory } from '../../generated/prisma/enums';
import { CurrentPrincipal } from '../auth/current-principal.decorator';
import type { AuthenticatedPrincipal } from '../authorization/authorization.types';
import { RequirePermissions } from '../authorization/permissions.decorator';
import { PERMISSION_CODES } from '../authorization/rbac.constants';
import {
  CorrectSupplierTransferDto,
  CreateSupplierTransferDto,
  CreateSupplierTransferReturnDto,
  ListSupplierTransfersDto,
  SupplierTransferDetailDto,
  SupplierTransferDto,
  SupplierTransferListDto,
  SupplierTransferRangeDto,
  SupplierTransferReportRowDto,
  SupplierTransferSupplierDto,
} from './dto/supplier-transfer.dto';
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
import { SupplierTransfersService } from './supplier-transfers.service';

class SupplierTransferDocumentDto extends FinanceDocumentDto {
  @ApiProperty({ enum: SupplierDocumentCategory })
  category!: SupplierDocumentCategory;
}

@Controller('finance/supplier-transfers')
export class SupplierTransfersController {
  constructor(
    private readonly transfers: SupplierTransfersService,
    private readonly documents: FinanceDocumentsService,
  ) {}

  @Header('Cache-Control', 'private, no-store')
  @Get()
  @RequirePermissions(PERMISSION_CODES.FINANCE_READ)
  @ApiOkResponse({ type: SupplierTransferListDto })
  list(@Query() query: ListSupplierTransfersDto) {
    return this.transfers.list(query);
  }

  @Header('Cache-Control', 'private, no-store')
  @Get('suppliers')
  @RequirePermissions(PERMISSION_CODES.FINANCE_READ)
  @ApiOkResponse({ type: SupplierTransferSupplierDto, isArray: true })
  suppliers() {
    return this.transfers.suppliers();
  }

  @Header('Cache-Control', 'private, no-store')
  @Get('report')
  @RequirePermissions(PERMISSION_CODES.FINANCE_READ)
  @ApiOkResponse({ type: SupplierTransferReportRowDto, isArray: true })
  report(@Query() query: SupplierTransferRangeDto) {
    return this.transfers.report(query);
  }

  @Header('Cache-Control', 'private, no-store')
  @Get('report/export')
  @RequirePermissions(PERMISSION_CODES.FINANCE_READ, PERMISSION_CODES.FINANCE_EXPORT)
  @ApiOkResponse({ type: SupplierTransferReportRowDto, isArray: true })
  exportReport(@Query() query: SupplierTransferRangeDto) {
    return this.transfers.report(query);
  }

  @Header('Cache-Control', 'private, no-store')
  @Get(':id')
  @RequirePermissions(PERMISSION_CODES.FINANCE_READ)
  @ApiOkResponse({ type: SupplierTransferDetailDto })
  detail(@Param('id', ParseUUIDPipe) id: string) {
    return this.transfers.detail(id);
  }

  @Post()
  @RequirePermissions(PERMISSION_CODES.FINANCE_READ, PERMISSION_CODES.FINANCE_RECORD)
  @ApiCreatedResponse({ type: SupplierTransferDto })
  create(
    @Body() dto: CreateSupplierTransferDto,
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
  ) {
    return this.transfers.create(dto, principal);
  }

  @Patch(':id')
  @RequirePermissions(PERMISSION_CODES.FINANCE_READ, PERMISSION_CODES.FINANCE_CORRECT)
  @ApiOkResponse({ type: SupplierTransferDto })
  correct(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CorrectSupplierTransferDto,
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
  ) {
    return this.transfers.correct(id, dto, principal);
  }

  @Post(':id/returns')
  @RequirePermissions(PERMISSION_CODES.FINANCE_READ, PERMISSION_CODES.FINANCE_RECORD)
  @ApiCreatedResponse({ type: SupplierTransferDto })
  receiveReturn(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateSupplierTransferReturnDto,
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
  ) {
    return this.transfers.receiveReturn(id, dto, principal);
  }

  @Header('Cache-Control', 'private, no-store')
  @Get(':id/documents')
  @RequirePermissions(PERMISSION_CODES.FINANCE_READ, PERMISSION_CODES.FINANCE_DOCUMENTS_READ)
  @ApiOkResponse({ type: SupplierTransferDocumentDto, isArray: true })
  listDocuments(@Param('id', ParseUUIDPipe) id: string) {
    return this.documents.listSupplierDocuments(id);
  }

  @Post(':id/documents/:category')
  @RequirePermissions(PERMISSION_CODES.FINANCE_READ, PERMISSION_CODES.FINANCE_DOCUMENTS_WRITE)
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
      properties: { files: { type: 'array', items: { type: 'string', format: 'binary' } } },
    },
  })
  @ApiCreatedResponse({ type: FinanceDocumentsCreatedDto })
  attach(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('category', new ParseEnumPipe(SupplierDocumentCategory))
    category: SupplierDocumentCategory,
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @UploadedFiles() files: Parameters<FinanceDocumentsService['attachToSupplierTransfer']>[3] = [],
  ) {
    return this.documents.attachToSupplierTransfer(id, category, principal.userId, files);
  }

  @Header('Cache-Control', 'private, no-store')
  @Get(':id/documents/:documentId')
  @RequirePermissions(PERMISSION_CODES.FINANCE_READ, PERMISSION_CODES.FINANCE_DOCUMENTS_READ)
  @ApiProduces('application/octet-stream')
  @ApiOkResponse({ schema: { type: 'string', format: 'binary' } })
  async download(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('documentId', ParseUUIDPipe) documentId: string,
    @Res({ passthrough: true }) response: Response,
  ) {
    return streamFinanceDocument(
      await this.documents.downloadSupplierDocument(id, documentId),
      response,
    );
  }
}
