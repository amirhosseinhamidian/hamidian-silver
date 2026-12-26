import { BadRequestException, ConflictException } from '@nestjs/common';
import type { FinanceFundPosition } from '../../../generated/prisma/client';
import type { FundAsset } from '../../../generated/prisma/enums';
import { actualDay, requiredReason } from '../finance-movement';
import type { RecordFundMovementDto, FundMovementLegDto } from './fund-movements.dto';
import { fundAssetPrecision, parseQuantity, quantityScale } from './fund-valuation';

const maxBookAmount = 9_223_372_036_854_775_807n;
const maxQuantity = 10n ** 21n - 1n;

export function fundMovementInput(fundId: string, dto: RecordFundMovementDto) {
  const targetFundId = dto.targetFundId?.toLowerCase() ?? null;
  const accountId = dto.accountId?.toLowerCase() ?? null;
  const quantity = readQuantity(dto.asset, dto.quantity);
  const isConversion = dto.kind === 'CONVERT';
  const isDeposit = dto.kind === 'DEPOSIT';
  const isWithdrawal = dto.kind === 'WITHDRAW';
  const destination = text(dto.destination);
  const reason = isWithdrawal ? requiredReason(dto.reason ?? '') : text(dto.reason);

  if ((dto.kind === 'TRANSFER') !== Boolean(targetFundId) || fundId === targetFundId)
    throw new BadRequestException('Choose a different destination fund for a transfer.');
  if (
    isConversion
      ? !dto.targetAsset || !dto.targetQuantity || dto.targetAsset === dto.asset
      : Boolean(dto.targetAsset || dto.targetQuantity)
  )
    throw new BadRequestException('A conversion needs different assets and both quantities.');
  if (Boolean(dto.feeAsset) !== Boolean(dto.feeQuantity) || (!isConversion && dto.feeAsset))
    throw new BadRequestException('Set the fee asset and quantity for a conversion.');
  if (
    (destination && !isWithdrawal) ||
    (accountId && !isDeposit && !(isWithdrawal && dto.asset === 'TOMAN'))
  )
    throw new BadRequestException('Account or destination is not applicable to this movement.');
  if (
    (dto.purchaseToman && (!isDeposit || dto.asset === 'TOMAN' || dto.usdRateToman)) ||
    (dto.usdRateToman && (!isDeposit || dto.asset !== 'USD'))
  )
    throw new BadRequestException(
      'Enter the actual purchase amount or the applicable dollar rate.',
    );

  const actualRate = dto.usdRateToman ? readPositive(dto.usdRateToman, 6) : null;
  const purchaseValue = isDeposit
    ? dto.asset === 'TOMAN'
      ? quantity / quantityScale
      : dto.purchaseToman
        ? BigInt(dto.purchaseToman)
        : actualRate
          ? (actualRate * quantity + quantityScale ** 2n / 2n) / quantityScale ** 2n
          : null
    : null;
  if (purchaseValue !== null && purchaseValue === 0n)
    throw new BadRequestException('The confirmed purchase must be at least one toman.');
  if (isDeposit && accountId && purchaseValue === null)
    throw new BadRequestException('A paying account requires a known actual amount.');
  checkCost(purchaseValue);

  return {
    id: dto.id.toLowerCase(),
    fundId,
    targetFundId,
    accountId,
    day: actualDay(dto.day),
    kind: dto.kind,
    asset: dto.asset,
    quantity: decimal(quantity),
    targetAsset: dto.targetAsset ?? null,
    targetQuantity:
      dto.targetAsset && dto.targetQuantity
        ? decimal(readQuantity(dto.targetAsset, dto.targetQuantity))
        : null,
    feeAsset: dto.feeAsset ?? null,
    feeQuantity:
      dto.feeAsset && dto.feeQuantity ? decimal(readQuantity(dto.feeAsset, dto.feeQuantity)) : null,
    purchaseValue,
    actualRate: actualRate === null ? null : decimal(actualRate),
    note: text(dto.note),
    destination,
    reason,
  };
}

export type FundMovementInput = ReturnType<typeof fundMovementInput>;
type State = { quantity: bigint; cost: bigint | null };

export function calculateFundMovement(input: FundMovementInput, positions: FinanceFundPosition[]) {
  const byAsset = new Map(positions.map((row) => [positionKey(row.fundId, row.asset), row]));
  const changes = new Map<
    string,
    { fundId: string; asset: FundAsset; before: State; after: State }
  >();
  function slot(fundId: string, asset: FundAsset) {
    const key = positionKey(fundId, asset);
    const current = changes.get(key);
    if (current) return current;
    const row = byAsset.get(key);
    const initial = row
      ? { quantity: parseQuantity(row.quantity), cost: row.costBasisToman }
      : { quantity: 0n, cost: 0n };
    const next = { fundId, asset, before: initial, after: initial };
    changes.set(key, next);
    return next;
  }
  function remove(fundId: string, asset: FundAsset, quantity: bigint) {
    const position = slot(fundId, asset);
    const old = position.after;
    if (old.quantity < quantity) throw new ConflictException('Insufficient fund position.');
    const removedCost = old.cost === null ? null : (old.cost * quantity) / old.quantity;
    const remaining = old.quantity - quantity;
    position.after = {
      quantity: remaining,
      cost: !remaining ? 0n : old.cost === null ? null : old.cost - removedCost!,
    };
    return removedCost;
  }
  function add(fundId: string, asset: FundAsset, quantity: bigint, cost: bigint | null) {
    const position = slot(fundId, asset);
    const previous = position.after;
    const nextQuantity = previous.quantity + quantity;
    const nextCost = previous.cost === null || cost === null ? null : previous.cost + cost;
    if (nextQuantity > maxQuantity)
      throw new BadRequestException('The resulting fund quantity is too large.');
    checkCost(nextCost);
    position.after = { quantity: nextQuantity, cost: nextCost };
  }

  const quantity = parseQuantity(input.quantity);
  let sourceCostToman = null;
  let targetCostToman = null;
  let transactionRate = input.actualRate;
  if (input.kind === 'DEPOSIT') {
    targetCostToman = input.purchaseValue;
    add(input.fundId, input.asset, quantity, targetCostToman);
  } else {
    sourceCostToman = remove(input.fundId, input.asset, quantity);
    if (input.targetFundId) {
      targetCostToman = sourceCostToman;
      add(input.targetFundId, input.asset, quantity, targetCostToman);
    }
    if (input.targetAsset && input.targetQuantity) {
      const received = parseQuantity(input.targetQuantity);
      targetCostToman = input.targetAsset === 'TOMAN' ? received / quantityScale : sourceCostToman;
      add(input.fundId, input.targetAsset, received, targetCostToman);
      const scale = 10n ** 24n;
      transactionRate = decimal((quantity * scale + received / 2n) / received, 24);
    }
  }

  const feeCostToman =
    input.feeAsset && input.feeQuantity
      ? remove(input.fundId, input.feeAsset, parseQuantity(input.feeQuantity))
      : null;
  const legs: FundMovementLegDto[] = [...changes.values()].map(
    ({ fundId, asset, before, after }) => ({
      fundId,
      asset,
      before: decimal(before.quantity),
      after: decimal(after.quantity),
      beforeCostToman: before.cost?.toString() ?? null,
      afterCostToman: after.cost?.toString() ?? null,
    }),
  );
  return { legs, sourceCostToman, targetCostToman, feeCostToman, transactionRate };
}

function positionKey(fundId: string, asset: FundAsset) {
  return fundId + '/' + asset;
}

function checkCost(cost: bigint | null) {
  if (cost !== null && cost > maxBookAmount)
    throw new BadRequestException('The resulting cost is too large.');
}

function text(value?: string) {
  return value?.trim() ? requiredReason(value) : null;
}

function readQuantity(asset: FundAsset, amount: string) {
  return readPositive(amount, fundAssetPrecision(asset));
}

function readPositive(amount: string, precision: number) {
  const units = parseQuantity(amount);
  if ((amount.split('.')[1]?.length ?? 0) > precision || units <= 0n)
    throw new BadRequestException('Use a positive quantity with the correct unit precision.');
  return units;
}

function decimal(amount: bigint, precision = 6) {
  const digits = amount.toString().padStart(precision + 1, '0');
  const fraction = digits.slice(-precision).replace(/0+$/, '');
  return digits.slice(0, -precision) + (fraction ? '.' + fraction : '');
}
