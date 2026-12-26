import { Body, Controller, Get, Header, Post, Query } from '@nestjs/common';
import { ApiCreatedResponse, ApiOkResponse } from '@nestjs/swagger';
import { CurrentPrincipal } from '../auth/current-principal.decorator';
import type { AuthenticatedPrincipal } from '../authorization/authorization.types';
import { RequirePermissions } from '../authorization/permissions.decorator';
import { PERMISSION_CODES } from '../authorization/rbac.constants';
import {
  PaymentGatewaySettlementDto,
  PaymentReceiptBankOptionDto,
  RecordPaymentGatewaySettlementDto,
  UnsettledPaymentReceiptQueryDto,
  UnsettledPaymentReceiptsDto,
} from './dto/payment-gateway-settlement.dto';
import { PaymentAccountingService } from './payment-accounting.service';

@Controller('payments')
export class PaymentAccountingController {
  constructor(private readonly accounting: PaymentAccountingService) {}

  @Get('receipt-bank-options')
  @RequirePermissions(PERMISSION_CODES.ORDERS_STATUS_WRITE)
  @Header('Cache-Control', 'private, no-store')
  @ApiOkResponse({ type: PaymentReceiptBankOptionDto, isArray: true })
  receiptBankOptions() {
    return this.accounting.bankOptions();
  }

  @Get('gateway-settlements/receipts')
  @RequirePermissions(PERMISSION_CODES.FINANCE_READ, PERMISSION_CODES.FINANCE_RECORD)
  @Header('Cache-Control', 'private, no-store')
  @ApiOkResponse({ type: UnsettledPaymentReceiptsDto })
  unsettledReceipts(@Query() query: UnsettledPaymentReceiptQueryDto) {
    return this.accounting.unsettledReceipts(query.provider);
  }

  @Post('gateway-settlements')
  @RequirePermissions(PERMISSION_CODES.FINANCE_READ, PERMISSION_CODES.FINANCE_RECORD)
  @ApiCreatedResponse({ type: PaymentGatewaySettlementDto })
  recordSettlement(
    @Body() dto: RecordPaymentGatewaySettlementDto,
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
  ) {
    return this.accounting.recordSettlement(dto, principal.userId);
  }
}
