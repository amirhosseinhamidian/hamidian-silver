import {
  Body,
  Controller,
  Get,
  Header,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBody, ApiConsumes, ApiCreatedResponse, ApiOkResponse } from '@nestjs/swagger';
import { CurrentPrincipal } from '../auth/current-principal.decorator';
import type { AuthenticatedPrincipal } from '../authorization/authorization.types';
import { RequirePermissions } from '../authorization/permissions.decorator';
import { PERMISSION_CODES as p } from '../authorization/rbac.constants';
import {
  ManualRefundRequestDto,
  RecordRefundDisbursementDto,
  RefundHistoryQueryDto,
  RefundQueueItemDto,
  RefundQueuePageDto,
  RefundQueueQueryDto,
  RefundReportDto,
  RefundReportQueryDto,
  RefundOrderSearchDto,
  RefundOrderOptionDto,
} from './dto/refund-queue.dto';
import {
  FINANCE_DOCUMENT_MAX_BYTES,
  type FinanceDocumentUpload,
} from './finance-documents.service';
import { RefundQueueService } from './refund-queue.service';

@Controller('finance/refund-queue')
export class RefundQueueController {
  constructor(private readonly service: RefundQueueService) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  @RequirePermissions(p.FINANCE_READ)
  @ApiOkResponse({ type: RefundQueuePageDto })
  queue(@Query() query: RefundQueueQueryDto) {
    return this.service.queue(query);
  }

  @Get('history')
  @Header('Cache-Control', 'private, no-store')
  @RequirePermissions(p.FINANCE_READ)
  @ApiOkResponse({ type: RefundQueuePageDto })
  history(@Query() query: RefundHistoryQueryDto) {
    return this.service.history(query);
  }

  @Get('report')
  @Header('Cache-Control', 'private, no-store')
  @RequirePermissions(p.FINANCE_READ)
  @ApiOkResponse({ type: RefundReportDto })
  report(@Query() query: RefundReportQueryDto) {
    return this.service.report(query);
  }

  @Get('orders')
  @Header('Cache-Control', 'private, no-store')
  @RequirePermissions(p.FINANCE_READ, p.FINANCE_RECORD)
  @ApiOkResponse({ type: RefundOrderOptionDto, isArray: true })
  orders(@Query() query: RefundOrderSearchDto) {
    return this.service.orders(query.search);
  }

  @Get(':id')
  @Header('Cache-Control', 'private, no-store')
  @RequirePermissions(p.FINANCE_READ)
  @ApiOkResponse({ type: RefundQueueItemDto })
  detail(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.detail(id);
  }

  @Post()
  @RequirePermissions(p.FINANCE_READ, p.FINANCE_RECORD)
  @ApiCreatedResponse({ type: RefundQueueItemDto })
  request(@Body() dto: ManualRefundRequestDto, @CurrentPrincipal() actor: AuthenticatedPrincipal) {
    return this.service.request(dto, actor.userId);
  }

  @Post(':id/disbursements')
  @RequirePermissions(p.FINANCE_READ, p.FINANCE_RECORD, p.FINANCE_DOCUMENTS_WRITE)
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['id', 'paidDay', 'amountToman', 'receipt'],
      properties: {
        receipt: { type: 'string', format: 'binary' },
        id: { type: 'string', format: 'uuid' },
        amountToman: { type: 'integer' },
        paidDay: { type: 'string', format: 'date' },
        accountId: { type: 'string', format: 'uuid' },
        reference: { type: 'string' },
        note: { type: 'string' },
      },
    },
  })
  @ApiCreatedResponse({ type: RefundQueueItemDto })
  @UseInterceptors(
    FileInterceptor('receipt', {
      limits: {
        fileSize: FINANCE_DOCUMENT_MAX_BYTES,
        files: 1,
        fields: 6,
        fieldSize: 4096,
        parts: 8,
      },
    }),
  )
  record(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RecordRefundDisbursementDto,
    @UploadedFile() file: FinanceDocumentUpload,
    @CurrentPrincipal() actor: AuthenticatedPrincipal,
  ) {
    return this.service.record(id, dto, file, actor);
  }
}
