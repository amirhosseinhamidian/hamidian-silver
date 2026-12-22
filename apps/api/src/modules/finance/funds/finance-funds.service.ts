import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '../../../generated/prisma/client';
import { PrismaService } from '../../../infrastructure/database/prisma.service';
import { attachHumanAuditEvent } from '../../audit/audit-event';
import type { AuthenticatedPrincipal } from '../../authorization/authorization.types';
import { checkAccount, day, requiredReason } from '../finance-movement';
import { MarketRatesService } from '../market-rates/market-rates.service';
import type { CreateFinanceFundDto, FinanceFundsQueryDto } from './finance-funds.dto';
import { fundAssetPrecision, fundRelations, presentFund } from './fund-valuation';

const limit = 25;

@Injectable()
export class FinanceFundsService {
  constructor(
    private readonly db: PrismaService,
    private readonly rates: MarketRatesService,
  ) {}

  list(query: FinanceFundsQueryDto) {
    return this.db.$transaction(
      async (tx) => {
        const where = { archivedAt: query.status === 'archived' ? { not: null } : null };
        const rows = await tx.financeFund.findMany({
          where,
          include: fundRelations,
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          skip: (query.page - 1) * limit,
          take: limit,
        });
        const total = await tx.financeFund.count({ where });
        const rates = await this.rates.latest(tx);
        return { rows: rows.map((row) => presentFund(row, rates)), total, limit };
      },
      { isolationLevel: 'RepeatableRead' },
    );
  }

  get(id: string) {
    return this.db.$transaction(
      async (tx) => {
        const fund = await findFund(tx, id);
        return presentFund(fund, await this.rates.latest(tx));
      },
      { isolationLevel: 'RepeatableRead' },
    );
  }

  async create(dto: CreateFinanceFundDto, actor: AuthenticatedPrincipal) {
    const input = fundInput(dto);
    const fund = await this.db.$transaction(async (tx) => {
      const existing = await tx.financeFund.findUnique({
        where: { id: dto.id },
        include: fundRelations,
      });
      if (existing) return matchingFund(existing, input, actor.userId);
      await checkAccount(tx, input.accountId, actor);
      await tx.financeFund.createMany({
        data: { id: dto.id, ...input, createdById: actor.userId },
        skipDuplicates: true,
      });
      return matchingFund(await findFund(tx, dto.id), input, actor.userId);
    });
    const result = presentFund(fund, await this.rates.latest());
    attachHumanAuditEvent(result, {
      title: 'صندوق مالی ایجاد شد.',
      operationType: 'CREATE',
      entityName: fund.name,
      changes: [],
    });
    return result;
  }

  async archive(id: string, reasonInput: string, actorId: string) {
    const reason = requiredReason(reasonInput);
    const fund = await this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM finance_funds WHERE id = ${id}::uuid FOR UPDATE`;
      const existing = await findFund(tx, id);
      if (existing.archivedAt) {
        if (existing.archiveReason !== reason || existing.archivedById !== actorId) {
          throw new ConflictException('The fund has already been archived.');
        }
        return existing;
      }
      if (existing.positions.some(({ quantity }) => quantity.gt(0))) {
        throw new ConflictException('Settle the remaining holdings before archiving this fund.');
      }
      return tx.financeFund.update({
        where: { id },
        data: { archivedAt: new Date(), archivedById: actorId, archiveReason: reason },
        include: fundRelations,
      });
    });
    const result = presentFund(fund, []);
    attachHumanAuditEvent(result, {
      title: 'صندوق مالی بایگانی شد.',
      operationType: 'STATUS_CHANGE',
      entityName: fund.name,
      changes: [{ field: 'status', label: 'وضعیت', before: 'فعال', after: 'بایگانی' }],
    });
    return result;
  }
}

async function findFund(tx: Prisma.TransactionClient, id: string) {
  const fund = await tx.financeFund.findUnique({ where: { id }, include: fundRelations });
  if (!fund) throw new NotFoundException('Fund was not found.');
  return fund;
}

function fundInput(dto: CreateFinanceFundDto) {
  const goalAsset = dto.goalAsset ?? null;
  const goalQuantity = dto.goalQuantity ?? null;
  if (Boolean(goalAsset) !== Boolean(goalQuantity) || (dto.goalDate && !goalAsset)) {
    throw new BadRequestException('Set both a goal asset and amount or leave the goal empty.');
  }

  return {
    name: requiredReason(dto.name),
    description: optionalText(dto.description),
    goalAsset,
    goalQuantity:
      goalAsset && goalQuantity
        ? positiveDecimal(goalQuantity, fundAssetPrecision(goalAsset))
        : null,
    goalDate: dto.goalDate ? day(dto.goalDate) : null,
    ...allocationRule(dto),
    accountId: dto.accountId?.toLowerCase() ?? null,
    location: optionalText(dto.location),
  };
}

export function allocationRule(
  dto: Pick<CreateFinanceFundDto, 'allocationMode' | 'allocationValue'>,
) {
  const allocationValue = dto.allocationValue ?? null;
  if (dto.allocationMode === 'MANUAL' ? allocationValue !== null : allocationValue === null) {
    throw new BadRequestException('Enter an amount or percent for the selected allocation rule.');
  }
  const allocation =
    allocationValue === null
      ? null
      : positiveDecimal(allocationValue, dto.allocationMode === 'FIXED' ? 0 : 2);
  if (dto.allocationMode === 'PERCENT' && allocation?.gt(100)) {
    throw new BadRequestException('Allocation percent cannot exceed 100.');
  }

  return { allocationMode: dto.allocationMode, allocationValue: allocation };
}

function optionalText(value?: string) {
  return value?.trim() ? requiredReason(value) : null;
}

function positiveDecimal(amount: string, precision: number) {
  const value = new Prisma.Decimal(amount);
  if ((amount.split('.')[1]?.length ?? 0) > precision || !value.gt(0)) {
    throw new BadRequestException('Enter a positive amount with the precision of its unit.');
  }
  return value;
}

function matchingFund(
  fund: Awaited<ReturnType<typeof findFund>>,
  input: ReturnType<typeof fundInput>,
  actorId: string,
) {
  const fields = { ...input };
  const matches = Object.entries(fields).every(([key, value]) => {
    const current = fund[key as keyof typeof fields];
    if (value instanceof Prisma.Decimal)
      return current instanceof Prisma.Decimal && value.eq(current);
    if (value instanceof Date) return current instanceof Date && +value === +current;
    return value === current;
  });
  if (fund.createdById !== actorId || !matches) {
    throw new ConflictException('This fund id already belongs to another request.');
  }
  return fund;
}
