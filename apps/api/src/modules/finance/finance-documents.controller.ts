import {
  Controller,
  Get,
  Header,
  Param,
  ParseUUIDPipe,
  Post,
  Res,
  StreamableFile,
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
import { CurrentPrincipal } from '../auth/current-principal.decorator';
import type { AuthenticatedPrincipal } from '../authorization/authorization.types';
import { RequirePermissions } from '../authorization/permissions.decorator';
import { PERMISSION_CODES } from '../authorization/rbac.constants';
import {
  FINANCE_DOCUMENT_BATCH_LIMIT,
  FINANCE_DOCUMENT_MAX_BYTES,
  FinanceDocumentsService,
} from './finance-documents.service';

export class FinanceDocumentDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  mimeType!: string;

  @ApiProperty()
  sizeBytes!: number;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: Date;
}

export class FinanceDocumentsCreatedDto {
  @ApiProperty({ type: FinanceDocumentDto, isArray: true })
  documents!: FinanceDocumentDto[];
}

@Controller('finance/journal/:eventId/documents')
export class FinanceDocumentsController {
  constructor(private readonly documents: FinanceDocumentsService) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  @RequirePermissions(PERMISSION_CODES.FINANCE_READ, PERMISSION_CODES.FINANCE_DOCUMENTS_READ)
  @ApiOkResponse({ type: FinanceDocumentDto, isArray: true })
  list(@Param('eventId', ParseUUIDPipe) eventId: string) {
    return this.documents.list(eventId);
  }

  @Post()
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
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @UploadedFiles() files: Parameters<FinanceDocumentsService['attach']>[2] = [],
  ) {
    return this.documents.attach(eventId, principal.userId, files);
  }

  @Get(':documentId')
  @RequirePermissions(PERMISSION_CODES.FINANCE_READ, PERMISSION_CODES.FINANCE_DOCUMENTS_READ)
  @ApiProduces('application/octet-stream')
  @ApiOkResponse({ schema: { type: 'string', format: 'binary' } })
  async download(
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Param('documentId', ParseUUIDPipe) id: string,
    @Res({ passthrough: true }) response: Response,
  ) {
    const file = await this.documents.download(eventId, id);
    return streamFinanceDocument(file, response);
  }
}

export function streamFinanceDocument(
  file: Awaited<ReturnType<FinanceDocumentsService['download']>>,
  response: Response,
) {
  const extension = file.mimeType.split('/')[1];
  response.set({
    'Cache-Control': 'private, no-store, max-age=0',
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'none'; sandbox",
  });
  return new StreamableFile(file.data, {
    type: 'application/octet-stream',
    disposition: `attachment; filename="finance-document-${file.id}.${extension}"`,
    length: file.sizeBytes,
  });
}
