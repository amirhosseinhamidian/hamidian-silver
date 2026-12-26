import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client';
import type { FinanceAccountPurpose } from '../../generated/prisma/enums';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import { attachHumanAuditEvent } from '../audit/audit-event';
import { hasValidIranianIbanChecksum, normalizeIranianIban } from '../payments/iranian-iban';
import {
  isPaymentGatewayCode,
  PAYMENT_GATEWAY_DEFINITIONS,
} from '../payments/payment-gateway.constants';
import type { CreateFinanceAccountDto, UpdateFinanceAccountDto } from './dto/finance-account.dto';

const accountInclude = {
  bank: { select: { bankName: true, accountNumber: true, cardNumber: true, archivedAt: true } },
  defaults: { select: { purpose: true }, orderBy: { purpose: 'asc' } },
} satisfies Prisma.FinanceAccountInclude;

type Account = Prisma.FinanceAccountGetPayload<{ include: typeof accountInclude }>;

@Injectable()
export class FinanceAccountsService {
  constructor(private readonly prisma: PrismaService) {}

  async list(db: Prisma.TransactionClient = this.prisma) {
    return (
      await db.financeAccount.findMany({
        include: accountInclude,
        orderBy: [{ isActive: 'desc' }, { kind: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
      })
    ).map(presentAccount);
  }

  async options() {
    return (
      await this.prisma.financeAccount.findMany({
        where: { isActive: true, OR: [{ bankId: null }, { bank: { archivedAt: null } }] },
        include: accountInclude,
        orderBy: [{ kind: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
      })
    ).map(presentOption);
  }

  async create(dto: CreateFinanceAccountDto, actorId: string) {
    const label = clean(dto.label);
    const isBank = dto.kind === 'BANK';
    const bankFields = [
      dto.bankName,
      dto.holderName,
      dto.cardNumber,
      dto.accountNumber,
      dto.ibanNumber,
    ];
    if (
      (!isBank && bankFields.some((value) => value != null)) ||
      (dto.kind !== 'GATEWAY' && dto.gatewayCode != null)
    ) {
      throw new BadRequestException('Account fields do not match the account kind.');
    }

    try {
      const account = await this.prisma.$transaction(async (tx) => {
        if (isBank) {
          const bankName = clean(dto.bankName);
          const holderName = clean(dto.holderName);
          const cardNumber = normalizeNumber(dto.cardNumber);
          const accountNumber = normalizeNumber(dto.accountNumber);
          const normalizedIban = normalizeIranianIban(dto.ibanNumber);
          const ibanNumber = typeof normalizedIban === 'string' ? normalizedIban : null;
          if (!bankName || bankName.length < 2 || !holderName || holderName.length < 2) {
            throw new BadRequestException('Bank and account holder are required.');
          }
          if (
            (!cardNumber && !accountNumber) ||
            (cardNumber && !/^\d{16}$/.test(cardNumber)) ||
            (accountNumber && !/^\d{1,34}$/.test(accountNumber)) ||
            (dto.ibanNumber && (!ibanNumber || !hasValidIranianIbanChecksum(ibanNumber)))
          ) {
            throw new BadRequestException(
              'A valid bank card or account number is required. Check the IBAN if supplied.',
            );
          }
          const bank = await tx.cardToCardAccount.create({
            data: {
              bankName,
              holderName,
              cardNumber,
              accountNumber,
              ibanNumber,
              isCheckoutCard: false,
              accountBankKey: accountNumber ? identityLabel(bankName) : null,
              updatedByUserId: actorId,
            },
            select: { id: true },
          });
          return tx.financeAccount.update({
            where: { id: bank.id },
            data: { label },
            include: accountInclude,
          });
        }

        if (dto.kind === 'CASH') {
          if (!label) throw new BadRequestException('A cash account requires a label.');
          return tx.financeAccount.create({
            data: { kind: 'CASH', label, cashKey: identityLabel(label) },
            include: accountInclude,
          });
        }

        const gatewayCode = clean(dto.gatewayCode);
        if (!gatewayCode || !isPaymentGatewayCode(gatewayCode)) {
          throw new BadRequestException('Select a supported payment gateway.');
        }
        return tx.financeAccount.create({
          data: { kind: 'GATEWAY', gatewayCode, label },
          include: accountInclude,
        });
      });
      return auditAccount(presentAccount(account), 'CREATE');
    } catch (error) {
      accountConflict(error);
    }
  }

  async update(id: string, dto: UpdateFinanceAccountDto) {
    const label = dto.label === undefined ? undefined : clean(dto.label);
    if (dto.isActive === undefined && label === undefined)
      throw new BadRequestException('No account changes supplied.');
    try {
      const account = await this.prisma.$transaction(async (tx) => {
        const current = await lockAccount(tx, id);
        if (current.bank?.archivedAt && dto.isActive)
          throw new ConflictException('This bank account is archived.');
        if (current.kind === 'CASH' && label === null)
          throw new BadRequestException('A cash account requires a label.');

        if (dto.isActive === false)
          await tx.financeAccountDefault.deleteMany({ where: { accountId: id } });
        return tx.financeAccount.update({
          where: { id },
          data: {
            isActive: dto.isActive,
            label,
            ...(current.kind === 'CASH' && label ? { cashKey: identityLabel(label) } : {}),
          },
          include: accountInclude,
        });
      });
      return auditAccount(presentAccount(account), 'UPDATE');
    } catch (error) {
      accountConflict(error);
    }
  }

  async setDefault(purpose: FinanceAccountPurpose, accountId: string | null) {
    return this.prisma.$transaction(async (tx) => {
      if (accountId === null) {
        await tx.financeAccountDefault.deleteMany({ where: { purpose } });
      } else {
        const account = await lockAccount(tx, accountId);
        if (!account.isActive || account.bank?.archivedAt)
          throw new ConflictException('Select an active account.');
        if (purpose === 'SOCIAL_RECEIPT' && account.kind !== 'BANK') {
          throw new BadRequestException('Social receipts require a bank account.');
        }
        await tx.financeAccountDefault.upsert({
          where: { purpose },
          create: { purpose, accountId },
          update: { accountId },
        });
      }
      return attachHumanAuditEvent(
        { purpose, accountId },
        {
          title: 'حساب پیش‌فرض مالی تغییر کرد.',
          operationType: 'UPDATE',
          entityName: null,
          changes: [],
        },
      );
    });
  }
}

async function lockAccount(tx: Prisma.TransactionClient, id: string) {
  await tx.$queryRaw`SELECT id FROM "finance_accounts" WHERE id = ${id}::uuid FOR UPDATE`;
  const account = await tx.financeAccount.findUnique({ where: { id }, include: accountInclude });
  if (!account) throw new NotFoundException('Financial account was not found.');
  return account;
}

function clean(value?: string | null) {
  return value?.trim() || null;
}

function identityLabel(value: string) {
  return value
    .normalize('NFKC')
    .replaceAll('ي', 'ی')
    .replaceAll('ك', 'ک')
    .replace(/\s+/gu, ' ')
    .toLowerCase();
}

function normalizeNumber(value?: string | null) {
  return (
    clean(value)
      ?.replace(/[۰-۹٠-٩]/gu, (char) => String(char.charCodeAt(0) & 15))
      .replace(/[\s-]/gu, '') || null
  );
}

function presentOption(account: Account) {
  const bankNumber = account.bank?.cardNumber ?? account.bank?.accountNumber;
  const gateway = PAYMENT_GATEWAY_DEFINITIONS.find((item) => item.code === account.gatewayCode);
  return {
    id: account.id,
    kind: account.kind,
    label:
      account.label ??
      (account.bank
        ? `${account.bank.bankName} • ${bankNumber?.slice(-4) ?? ''}`
        : (gateway?.displayName ?? account.gatewayCode ?? '')),
    defaults: account.defaults.map(({ purpose }) => purpose),
  };
}

function presentAccount(account: Account) {
  return {
    ...presentOption(account),
    isActive: account.isActive && !account.bank?.archivedAt,
    isArchived: Boolean(account.bank?.archivedAt),
    bankName: account.bank?.bankName ?? null,
    accountLastFour: account.bank?.accountNumber?.slice(-4) ?? null,
    cardLastFour: account.bank?.cardNumber?.slice(-4) ?? null,
    gatewayCode: account.gatewayCode,
    balanceToman: null,
    balanceComplete: false,
  };
}

function auditAccount(
  account: ReturnType<typeof presentAccount>,
  operationType: 'CREATE' | 'UPDATE',
) {
  return attachHumanAuditEvent(account, {
    title: operationType === 'CREATE' ? 'حساب مالی ثبت شد.' : 'حساب مالی به‌روزرسانی شد.',
    operationType,
    entityName: null,
    changes: [],
  });
}

function accountConflict(error: unknown): never {
  if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002') {
    throw new ConflictException('This financial account is already registered.');
  }
  throw error;
}
