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
  Put,
} from '@nestjs/common';
import { ApiCreatedResponse, ApiOkResponse } from '@nestjs/swagger';
import { FinanceAccountPurpose } from '../../generated/prisma/enums';
import { CurrentPrincipal } from '../auth/current-principal.decorator';
import type { AuthenticatedPrincipal } from '../authorization/authorization.types';
import { RequirePermissions } from '../authorization/permissions.decorator';
import { PERMISSION_CODES } from '../authorization/rbac.constants';
import {
  CreateFinanceAccountDto,
  FinanceAccountOptionDto,
  FinanceAccountResponseDto,
  SetFinanceAccountDefaultDto,
  UpdateFinanceAccountDto,
} from './dto/finance-account.dto';
import { FinanceAccountsService } from './finance-accounts.service';

@Controller('finance/accounts')
export class FinanceAccountsController {
  constructor(private readonly accounts: FinanceAccountsService) {}

  @Get()
  @RequirePermissions(PERMISSION_CODES.FINANCE_READ)
  @Header('Cache-Control', 'private, no-store')
  @ApiOkResponse({ type: FinanceAccountResponseDto, isArray: true })
  list() {
    return this.accounts.list();
  }

  @Get('options')
  @RequirePermissions(PERMISSION_CODES.FINANCE_ACCOUNTS_SELECT)
  @Header('Cache-Control', 'private, no-store')
  @ApiOkResponse({ type: FinanceAccountOptionDto, isArray: true })
  options() {
    return this.accounts.options();
  }

  @Post()
  @RequirePermissions(PERMISSION_CODES.FINANCE_ACCOUNTS_MANAGE)
  @ApiCreatedResponse({ type: FinanceAccountResponseDto })
  create(
    @Body() dto: CreateFinanceAccountDto,
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
  ) {
    return this.accounts.create(dto, principal.userId);
  }

  @Patch(':id')
  @RequirePermissions(PERMISSION_CODES.FINANCE_ACCOUNTS_MANAGE)
  @ApiOkResponse({ type: FinanceAccountResponseDto })
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateFinanceAccountDto) {
    return this.accounts.update(id, dto);
  }

  @Put('defaults/:purpose')
  @RequirePermissions(PERMISSION_CODES.FINANCE_ACCOUNTS_MANAGE)
  setDefault(
    @Param('purpose', new ParseEnumPipe(FinanceAccountPurpose)) purpose: FinanceAccountPurpose,
    @Body() dto: SetFinanceAccountDefaultDto,
  ) {
    return this.accounts.setDefault(purpose, dto.accountId);
  }
}
