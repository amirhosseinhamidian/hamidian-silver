import {
  Body,
  Controller,
  Get,
  Header,
  Param,
  ParseUUIDPipe,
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
  ApiExtraModels,
  ApiOkResponse,
  ApiProduces,
  getSchemaPath,
} from '@nestjs/swagger';
import type { Response } from 'express';
import { CurrentPrincipal } from '../../auth/current-principal.decorator';
import type { AuthenticatedPrincipal } from '../../authorization/authorization.types';
import { RequirePermissions } from '../../authorization/permissions.decorator';
import { PERMISSION_CODES as p } from '../../authorization/rbac.constants';
import { FinanceDocumentDto, streamFinanceDocument } from '../finance-documents.controller';
import {
  FINANCE_DOCUMENT_BATCH_LIMIT,
  FINANCE_DOCUMENT_MAX_BYTES,
  type FinanceDocumentUpload,
} from '../finance-documents.service';
import {
  FundMovementDto,
  FundMovementQueryDto,
  FundMovementsPageDto,
  RecordFundMovementDto,
  ReverseFundMovementDto,
} from './fund-movements.dto';
import { FundMovementsService } from './fund-movements.service';

@ApiExtraModels(RecordFundMovementDto)
@Controller('finance/funds/:fundId/movements')
export class FundMovementsController {
  constructor(private readonly movements: FundMovementsService) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  @RequirePermissions(p.FINANCE_READ)
  @ApiOkResponse({ type: FundMovementsPageDto })
  list(@Param('fundId', ParseUUIDPipe) fundId: string, @Query() query: FundMovementQueryDto) {
    return this.movements.list(fundId, query.page);
  }

  @Post()
  @RequirePermissions(p.FINANCE_READ, p.FINANCE_RECORD)
  @UseInterceptors(
    FilesInterceptor('files', FINANCE_DOCUMENT_BATCH_LIMIT, {
      limits: {
        fileSize: FINANCE_DOCUMENT_MAX_BYTES,
        files: FINANCE_DOCUMENT_BATCH_LIMIT,
        fields: 16,
        fieldSize: 4096,
      },
    }),
  )
  @ApiConsumes('multipart/form-data', 'application/json')
  @ApiBody({
    schema: {
      allOf: [
        { $ref: getSchemaPath(RecordFundMovementDto) },
        {
          type: 'object',
          properties: { files: { type: 'array', items: { type: 'string', format: 'binary' } } },
        },
      ],
    },
  })
  @ApiCreatedResponse({ type: FundMovementDto })
  record(
    @Param('fundId', ParseUUIDPipe) fundId: string,
    @Body() dto: RecordFundMovementDto,
    @CurrentPrincipal() actor: AuthenticatedPrincipal,
    @UploadedFiles() files: FinanceDocumentUpload[] = [],
  ) {
    return this.movements.record(fundId.toLowerCase(), dto, actor, files);
  }

  @Post(':movementId/reverse')
  @RequirePermissions(p.FINANCE_READ, p.FINANCE_CORRECT)
  @ApiCreatedResponse({ type: FundMovementDto })
  reverse(
    @Param('fundId', ParseUUIDPipe) fundId: string,
    @Param('movementId', ParseUUIDPipe) movementId: string,
    @Body() dto: ReverseFundMovementDto,
    @CurrentPrincipal() actor: AuthenticatedPrincipal,
  ) {
    return this.movements.reverse(
      fundId.toLowerCase(),
      movementId.toLowerCase(),
      dto,
      actor.userId,
    );
  }

  @Get(':movementId/documents')
  @Header('Cache-Control', 'private, no-store')
  @RequirePermissions(p.FINANCE_READ, p.FINANCE_DOCUMENTS_READ)
  @ApiOkResponse({ type: [FinanceDocumentDto] })
  documents(
    @Param('fundId', ParseUUIDPipe) fundId: string,
    @Param('movementId', ParseUUIDPipe) movementId: string,
  ) {
    return this.movements.listDocuments(fundId, movementId);
  }

  @Get(':movementId/documents/:documentId')
  @RequirePermissions(p.FINANCE_READ, p.FINANCE_DOCUMENTS_READ)
  @ApiProduces('application/octet-stream')
  @ApiOkResponse({ schema: { type: 'string', format: 'binary' } })
  async download(
    @Param('fundId', ParseUUIDPipe) fundId: string,
    @Param('movementId', ParseUUIDPipe) movementId: string,
    @Param('documentId', ParseUUIDPipe) documentId: string,
    @Res({ passthrough: true }) response: Response,
  ) {
    const file = await this.movements.download(fundId, movementId, documentId);
    return streamFinanceDocument(file, response);
  }
}
