import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import type { Prisma } from '../../generated/prisma/client';
import { FinanceJournalKind, FinanceJournalSide } from '../../generated/prisma/enums';

export const customerAdvancesAccount = 'customer:advances';
export const customerRefundsDueAccount = 'customer:refunds-due';

type JournalPosting = {
  accountRef: string;
  side: FinanceJournalSide;
  amountToman: bigint;
};

type JournalSource = {
  sourceNamespace: string;
  sourceId: string;
  occurrence?: number;
  eventVersion?: number;
  effectiveAt: Date;
  actorId?: string | null;
  evidenceRef?: string | null;
  reason?: string | null;
};

export type PostFinanceJournalEvent = JournalSource & {
  kind: FinanceJournalKind;
  orderId?: string | null;
  paidAt?: Date | null;
  postings: readonly JournalPosting[];
};

export type ReverseFinanceJournalEvent = JournalSource & {
  actorId: string;
  reason: string;
};

const journalEventInclude = {
  postings: { orderBy: { position: 'asc' } },
} satisfies Prisma.FinanceJournalEventInclude;

type FinanceJournalRecord = Prisma.FinanceJournalEventGetPayload<{
  include: typeof journalEventInclude;
}>;

const maxBigint = 9_223_372_036_854_775_807n;
const maxInteger = 2_147_483_647;
const uuidPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

@Injectable()
export class FinanceJournalService {
  /** The source mutation and its journal event belong in the same transaction. */
  post(tx: Prisma.TransactionClient, input: PostFinanceJournalEvent) {
    return this.append(tx, input, null);
  }

  async reverse(
    tx: Prisma.TransactionClient,
    originalId: string,
    input: ReverseFinanceJournalEvent,
  ) {
    const original = await tx.financeJournalEvent.findUnique({
      where: { id: uuid(originalId, 'Original event ID') },
      include: journalEventInclude,
    });

    if (!original) throw new NotFoundException('The original finance journal event was not found.');
    if (original.reversalOfId) throw new ConflictException('A reversal cannot itself be reversed.');
    if (!input.actorId || !input.reason?.trim()) {
      throw new BadRequestException(
        'Reversing a finance journal event requires an actor and reason.',
      );
    }

    return this.append(
      tx,
      {
        ...input,
        kind: original.kind,
        orderId: original.orderId,
        paidAt: null,
        postings: original.postings.map(({ accountRef, side, amountToman }) => ({
          accountRef,
          side:
            side === FinanceJournalSide.DEBIT
              ? FinanceJournalSide.CREDIT
              : FinanceJournalSide.DEBIT,
          amountToman,
        })),
      },
      original.id,
    );
  }

  private async append(
    tx: Prisma.TransactionClient,
    input: PostFinanceJournalEvent,
    reversalOfId: string | null,
  ): Promise<FinanceJournalRecord> {
    const { postings, ...event } = normalizeEvent(input, reversalOfId);
    const id = randomUUID();
    // ON CONFLICT leaves the caller's transaction usable for comparing a concurrent winner.
    const { count } = await tx.financeJournalEvent.createMany({
      data: { id, ...event },
      skipDuplicates: true,
    });

    if (count === 1) {
      await tx.financeJournalPosting.createMany({
        data: postings.map((posting) => ({ eventId: id, ...posting })),
      });
      return tx.financeJournalEvent.findUniqueOrThrow({
        where: { id },
        include: journalEventInclude,
      });
    }

    const { sourceNamespace, sourceId, kind, occurrence } = event;
    const existing = await tx.financeJournalEvent.findUnique({
      where: {
        sourceNamespace_sourceId_kind_occurrence: { sourceNamespace, sourceId, kind, occurrence },
      },
      include: journalEventInclude,
    });

    if (!existing) throw new ConflictException('This finance journal event was already reversed.');

    const {
      id: _id,
      recordedAt: _recordedAt,
      postings: recordedPostings,
      ...recordedEvent
    } = existing;
    const lines = recordedPostings.map(({ eventId: _eventId, ...line }) => line);
    if (!isDeepStrictEqual(event, recordedEvent) || !isDeepStrictEqual(postings, lines)) {
      throw new ConflictException(
        'The finance journal event source is already used with different values.',
      );
    }
    return existing;
  }
}

function normalizeEvent(input: PostFinanceJournalEvent, reversalOfId: string | null) {
  if (
    input.sourceNamespace !== input.sourceNamespace.trim() ||
    !/^[a-z][a-z0-9._-]{0,63}$/.test(input.sourceNamespace)
  ) {
    throw new BadRequestException('The finance journal source namespace is invalid.');
  }
  if (!Object.values(FinanceJournalKind).includes(input.kind)) {
    throw new BadRequestException('The finance journal event kind is invalid.');
  }
  if (input.sourceId.trim() !== input.sourceId) {
    throw new BadRequestException(
      'The finance journal source ID cannot have leading or trailing spaces.',
    );
  }

  let debit = 0n;
  let credit = 0n;
  const postings = input.postings.map(({ accountRef, side, amountToman }) => {
    if (typeof amountToman !== 'bigint' || amountToman <= 0n || amountToman > maxBigint) {
      throw new BadRequestException('A finance posting requires a positive whole amount in toman.');
    }
    if (side === FinanceJournalSide.DEBIT) debit += amountToman;
    else if (side === FinanceJournalSide.CREDIT) credit += amountToman;
    else throw new BadRequestException('The finance posting side is invalid.');

    return { accountRef: requiredText(accountRef, 160, 'Account reference'), side, amountToman };
  });

  if (debit === 0n || debit !== credit || debit > maxBigint) {
    throw new BadRequestException(
      'A finance journal event must have equal, positive debit and credit totals.',
    );
  }

  postings.sort((a, b) => {
    if (a.accountRef !== b.accountRef) return a.accountRef < b.accountRef ? -1 : 1;
    if (a.side !== b.side) return a.side < b.side ? -1 : 1;
    if (a.amountToman === b.amountToman) return 0;
    return a.amountToman < b.amountToman ? -1 : 1;
  });

  return {
    sourceNamespace: input.sourceNamespace,
    sourceId: requiredText(input.sourceId, 160, 'Source ID'),
    kind: input.kind,
    occurrence: positiveInteger(input.occurrence ?? 1, 'Occurrence'),
    eventVersion: positiveInteger(input.eventVersion ?? 1, 'Event version'),
    effectiveAt: timestamp(input.effectiveAt, 'Effective time'),
    paidAt: input.paidAt == null ? null : timestamp(input.paidAt, 'Payment time'),
    actorId: input.actorId == null ? null : uuid(input.actorId, 'Actor ID'),
    orderId: input.orderId == null ? null : uuid(input.orderId, 'Order ID'),
    evidenceRef:
      input.evidenceRef == null ? null : requiredText(input.evidenceRef, 160, 'Evidence reference'),
    reason: input.reason == null ? null : requiredText(input.reason, 500, 'Reason'),
    totalToman: debit,
    postingCount: postings.length,
    reversalOfId,
    postings: postings.map((posting, position) => ({ ...posting, position })),
  };
}

function requiredText(value: string, limit: number, label: string) {
  const clean = value.trim();
  if (!clean || Array.from(clean).length > limit || clean.includes('\0')) {
    throw new BadRequestException(`${label} is invalid.`);
  }
  return clean;
}

function positiveInteger(value: number, label: string) {
  if (!Number.isInteger(value) || value <= 0 || value > maxInteger) {
    throw new BadRequestException(`${label} must be a positive integer.`);
  }
  return value;
}

function timestamp(value: Date, label: string) {
  if (!(value instanceof Date) || !Number.isFinite(+value)) {
    throw new BadRequestException(`${label} must be a valid timestamp.`);
  }
  return new Date(+value);
}

function uuid(value: string, label: string) {
  if (!uuidPattern.test(value)) throw new BadRequestException(`${label} must be a UUID.`);
  return value.toLowerCase();
}
