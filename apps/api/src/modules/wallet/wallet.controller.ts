import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import { ApiCreatedResponse, ApiOkResponse } from '@nestjs/swagger';
import { attachHumanAuditEvent } from '../audit/audit-event';
import { CurrentPrincipal } from '../auth/current-principal.decorator';
import type { AuthenticatedPrincipal } from '../authorization/authorization.types';
import { RequirePermissions } from '../authorization/permissions.decorator';
import { PERMISSION_CODES } from '../authorization/rbac.constants';
import { DEFAULT_REWARD_ACTIVATION_DELAY_DAYS } from '../reward-policies/dto/reward-policy.dto';
import { RewardPoliciesService } from '../reward-policies/reward-policies.service';
import {
  ExtendWalletExpiryDto,
  WalletExpiryExtensionDto,
  WalletExpiryManagementDto,
  WalletExpiryQueryDto,
} from './dto/wallet-expiry.dto';
import {
  WalletBalanceDto,
  WalletCorrectionDto,
  WalletCustomerOptionDto,
  WalletCustomerSearchQueryDto,
  WalletAdminLedgerQueryDto,
  WalletDirectoryPageDto,
  WalletDirectoryQueryDto,
  WalletLedgerPageDto,
  WalletLedgerQueryDto,
  WalletOperationDto,
  WalletSimulationCustomerDto,
  WalletSimulationCustomerQueryDto,
} from './dto/wallet.dto';
import { WalletLedgerService } from './wallet-ledger.service';
import { CustomerClubTermsDto, CustomerWalletLedgerDto } from './dto/customer-wallet.dto';
import { GrowthCreditIssuanceService } from './growth-credit-issuance.service';

@Controller({ path: 'wallet', version: '1' })
export class WalletController {
  constructor(
    private readonly wallet: WalletLedgerService,
    private readonly policies: RewardPoliciesService,
    private readonly issuance: GrowthCreditIssuanceService,
  ) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  @ApiOkResponse({ type: WalletBalanceDto })
  balance(@CurrentPrincipal() principal: AuthenticatedPrincipal) {
    return this.wallet.balance(principal.userId);
  }

  @Get('club-terms')
  @Header('Cache-Control', 'private, no-store')
  @ApiOkResponse({ type: CustomerClubTermsDto })
  async clubTerms(): Promise<CustomerClubTermsDto> {
    const [{ policy }, issuance] = await Promise.all([
      this.policies.active(),
      this.issuance.status(),
    ]);
    const enabled = policy?.enabled === true;
    const purchaseRewardEnabled =
      enabled && issuance.mode === 'LIVE' && issuance.purchaseRewardWorkerEnabled;
    return {
      purchaseRewardEnabled,
      walletCheckoutEnabled: enabled && issuance.walletCheckoutEnabled,
      activationDelayDays: purchaseRewardEnabled
        ? (policy.definition.activationDelayDays ?? DEFAULT_REWARD_ACTIVATION_DELAY_DAYS)
        : null,
      expiryDays: purchaseRewardEnabled ? policy.definition.expiryDays : null,
    };
  }

  @Get('ledger')
  @Header('Cache-Control', 'private, no-store')
  @ApiOkResponse({ type: CustomerWalletLedgerDto })
  async customerHistory(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Query() query: WalletLedgerQueryDto,
  ): Promise<CustomerWalletLedgerDto> {
    const result = await this.wallet.history(principal.userId, query.page ?? 1);
    return {
      ...result,
      items: result.items.map(({ id, kind, recordedAt, movements }) => ({
        id,
        kind,
        recordedAt,
        movements: movements.map(
          ({
            lotId,
            source,
            originOrderId,
            expiresAt,
            reservationOrderId,
            amountToman,
            fromBucket,
            toBucket,
          }) => ({
            lotId,
            source,
            originOrderId: source === 'PURCHASE' ? originOrderId : null,
            expiresAt,
            reservationOrderId,
            amountToman,
            fromBucket,
            toBucket,
          }),
        ),
      })),
    };
  }

  @Post('admin/customers/search')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  @RequirePermissions(PERMISSION_CODES.FINANCE_READ)
  @ApiOkResponse({ type: WalletCustomerOptionDto, isArray: true })
  customers(@Body() query: WalletCustomerSearchQueryDto) {
    return this.wallet.findCustomers(query.q);
  }

  @Post('admin/customers/directory')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  @RequirePermissions(PERMISSION_CODES.FINANCE_READ)
  @ApiOkResponse({ type: WalletDirectoryPageDto })
  directory(@Body() query: WalletDirectoryQueryDto) {
    return this.wallet.directory(query);
  }

  @Post('admin/customers/simulation-context')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  @RequirePermissions(PERMISSION_CODES.FINANCE_READ)
  @ApiOkResponse({ type: WalletSimulationCustomerDto })
  simulationCustomer(@Body() query: WalletSimulationCustomerQueryDto) {
    return this.wallet.simulationCustomer(query.userId);
  }

  @Get('admin/:userId')
  @Header('Cache-Control', 'private, no-store')
  @RequirePermissions(PERMISSION_CODES.FINANCE_READ)
  @ApiOkResponse({ type: WalletBalanceDto })
  adminBalance(@Param('userId', ParseUUIDPipe) userId: string) {
    return this.wallet.balance(userId);
  }

  @Get('admin/:userId/ledger')
  @Header('Cache-Control', 'private, no-store')
  @RequirePermissions(PERMISSION_CODES.FINANCE_READ)
  @ApiOkResponse({ type: WalletLedgerPageDto })
  history(
    @Param('userId', ParseUUIDPipe) userId: string,
    @Query() query: WalletAdminLedgerQueryDto,
  ) {
    return this.wallet.history(userId, query.page ?? 1, query.kind);
  }

  @Get('admin/:userId/expiry-management')
  @Header('Cache-Control', 'private, no-store')
  @RequirePermissions(PERMISSION_CODES.FINANCE_READ)
  @ApiOkResponse({ type: WalletExpiryManagementDto })
  expiryManagement(
    @Param('userId', ParseUUIDPipe) userId: string,
    @Query() query: WalletExpiryQueryDto,
  ) {
    return this.wallet.expiryManagement(userId, query);
  }

  @Post('admin/:userId/expiry-extensions')
  @RequirePermissions(PERMISSION_CODES.FINANCE_READ, PERMISSION_CODES.FINANCE_WRITE)
  @ApiCreatedResponse({ type: WalletExpiryExtensionDto })
  async extendExpiry(
    @Param('userId', ParseUUIDPipe) userId: string,
    @Body() input: ExtendWalletExpiryDto,
    @CurrentPrincipal() actor: AuthenticatedPrincipal,
  ) {
    const result = await this.wallet.extendExpiry(userId, actor.userId, input);
    return attachHumanAuditEvent(result, {
      title: 'سررسید بستهٔ اعتبار تمدید شد.',
      operationType: 'UPDATE',
      entityName: result.lotId,
      changes: [
        {
          field: 'expiresAt',
          label: 'سررسید اعتبار',
          before: result.previousExpiresAt,
          after: result.expiresAt,
        },
        { field: 'reason', label: 'دلیل تمدید', before: null, after: result.reason },
      ],
    });
  }

  @Post('admin/:userId/corrections')
  @RequirePermissions(PERMISSION_CODES.FINANCE_READ, PERMISSION_CODES.FINANCE_WRITE)
  @ApiCreatedResponse({ type: WalletOperationDto })
  async correct(
    @Param('userId', ParseUUIDPipe) userId: string,
    @Body() input: WalletCorrectionDto,
    @CurrentPrincipal() actor: AuthenticatedPrincipal,
  ) {
    const request = {
      userId,
      idempotencyKey: input.requestId.toLowerCase(),
      amountToman: input.amountToman,
      reason: input.reason,
      actorUserId: actor.userId,
    };
    const result =
      input.kind === 'REVOKE_GRANT'
        ? await this.wallet.revokeGrant({ ...request, lotId: input.targetId })
        : await this.wallet.reverseCapture({ ...request, reservationId: input.targetId });
    return attachHumanAuditEvent(result, {
      title: 'اصلاح کیف پول ثبت شد.',
      operationType: 'UPDATE',
      entityName: result.id,
      changes: [
        { field: 'kind', label: 'نوع اصلاح', before: null, after: result.kind },
        { field: 'amountToman', label: 'مبلغ اصلاح', before: null, after: input.amountToman },
        { field: 'reason', label: 'دلیل اصلاح', before: null, after: result.reason },
      ],
    });
  }
}
