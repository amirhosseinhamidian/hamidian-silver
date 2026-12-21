import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import { attachHumanAuditEvent } from '../audit/audit-event';
import type { CreateExpenseCategoryDto, UpdateExpenseCategoryDto } from './dto/current-expense.dto';

const select = { id: true, name: true, isActive: true, version: true };

@Injectable()
export class ExpenseCategoriesService {
  constructor(private readonly prisma: PrismaService) {}

  list() {
    return this.prisma.expenseCategory.findMany({
      select,
      orderBy: [{ isActive: 'desc' }, { name: 'asc' }, { id: 'asc' }],
    });
  }

  async create(dto: CreateExpenseCategoryDto) {
    const id = dto.id.toLowerCase();
    const { name, nameKey } = categoryName(dto.name);
    let entry;
    try {
      entry = await this.prisma.expenseCategory.create({ data: { id, name, nameKey }, select });
    } catch (error) {
      if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== 'P2002')
        throw error;
      entry = await this.prisma.expenseCategory.findUnique({ where: { id }, select });
      if (entry?.name !== name) throw nameConflict();
    }
    return audit(entry, 'CREATE', 'دستهٔ هزینه ایجاد شد.');
  }

  async update(id: string, dto: UpdateExpenseCategoryDto) {
    const { name, nameKey } = categoryName(dto.name);
    let entry;
    try {
      const rows = await this.prisma.expenseCategory.updateManyAndReturn({
        where: { id, version: dto.version },
        data: { name, nameKey, isActive: dto.isActive, version: { increment: 1 } },
        select,
      });
      entry = rows[0];
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')
        throw nameConflict();
      throw error;
    }
    if (!entry) {
      entry = await this.prisma.expenseCategory.findUnique({ where: { id }, select });
      if (!entry) throw new NotFoundException('Expense category was not found.');
      if (
        entry.version !== dto.version + 1 ||
        entry.name !== name ||
        entry.isActive !== dto.isActive
      ) {
        throw new ConflictException('Reload the expense category before editing it.');
      }
    }
    return audit(entry, 'UPDATE', 'دستهٔ هزینه به‌روزرسانی شد.');
  }
}

function categoryName(raw: string) {
  const name = raw.normalize('NFC').trim().replace(/\s+/gu, ' ');
  const nameKey = name
    .normalize('NFKC')
    .replace(/[يى]/gu, 'ی')
    .replace(/ك/gu, 'ک')
    .replace(/[\s\u200c]+/gu, ' ')
    .trim()
    .toLowerCase();
  if (!nameKey || [...nameKey].length > 100 || [...name].length > 100 || name.includes('\0')) {
    throw new BadRequestException('A valid category name is required.');
  }
  return { name, nameKey };
}

function nameConflict() {
  return new ConflictException('This expense category name is already in use.');
}

function audit<T extends object>(result: T, operationType: 'CREATE' | 'UPDATE', title: string) {
  return attachHumanAuditEvent(result, { title, operationType, entityName: null, changes: [] });
}
