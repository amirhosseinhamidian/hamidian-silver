import type { components } from '@hamidian/contracts';
import { toPersianDigits } from '@/lib/presentation/formatters';
import { fundAssetLabels } from './finance-fund-form';

type Schemas = components['schemas'];
export type Fund = Schemas['FinanceFundDto'];
export type Asset = Schemas['FundAsset'];
export type Movement = Schemas['FundMovementDto'];
export type MovementKind = Exclude<Movement['kind'], 'REVERSAL'>;
export const movementNames: Record<Movement['kind'], string> = {
  DEPOSIT: 'ثبت واریز',
  WITHDRAW: 'ثبت برداشت',
  CONVERT: 'ثبت تبدیل',
  TRANSFER: 'ثبت انتقال',
  REVERSAL: 'سند جبرانی',
};
const number = new Intl.NumberFormat('fa-IR');

export function unit(asset: Asset) {
  if (asset.startsWith('COIN_')) return 'عدد ' + fundAssetLabels[asset];
  if (asset.startsWith('GOLD_') || asset.startsWith('SILVER_'))
    return 'گرم ' + fundAssetLabels[asset];
  return asset === 'USD' ? 'دلار' : 'تومان';
}

export function exactAmount(value: string, suffix = '') {
  const [integer, fraction] = value.split('.');
  return (
    number.format(BigInt(integer)) +
    (fraction ? '٫' + toPersianDigits(fraction) : '') +
    (suffix ? ' ' + suffix : '')
  );
}

const scale = BigInt(1_000_000);
export function scaled(value: string | null) {
  const [integer, fraction = ''] = (value ?? '0').split('.');
  return BigInt(integer) * scale + BigInt(fraction.padEnd(6, '0'));
}

export function unscale(value: bigint) {
  const absolute = value < BigInt(0) ? -value : value;
  const fraction = (absolute % scale).toString().padStart(6, '0').replace(/0+$/, '');
  return (
    (value < BigInt(0) ? '-' : '') +
    (absolute / scale).toString() +
    (fraction ? '.' + fraction : '')
  );
}

export function holding(fund: Fund | undefined, asset: Asset) {
  return fund?.positions.find((row) => row.asset === asset)?.quantity ?? '0';
}
