import { BadRequestException } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client';

const productFormDraftMaxBytes = 72 * 1024;

const mainFields = [
  'kind',
  'name',
  'slug',
  'shortDescription',
  'description',
  'salePriceToman',
  'compareAtPriceToman',
  'brandId',
  'countryId',
  'defaultPlatingType',
];
const settingsFields = [
  'templateSelection',
  'appliedTemplateId',
  'preferredCategoryId',
  'purchaseMode',
  'sizeMode',
  'sizeGroupId',
  'status',
];
const settingsLists = ['categoryIds', 'relatedIds', 'platingTypes'];
const settingsFlags = ['platingEdited', 'sizeEdited', 'referencesReviewed'];
const variantFields = [
  'id',
  'sku',
  'name',
  'weightGrams',
  'lengthMm',
  'salePriceToman',
  'compareAtPriceToman',
  'sizeId',
  'inventoryMode',
];
const sections = ['main', 'settings', 'attributes', 'typed', 'gift', 'variants', 'seo'];
const unsafeKeys = new Set(['__proto__', 'prototype', 'constructor']);

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function shape(
  value: unknown,
  required: readonly string[],
  optional: readonly string[] = [],
): value is Record<string, unknown> {
  return (
    record(value) &&
    required.every((key) => Object.hasOwn(value, key)) &&
    Object.keys(value).every((key) => required.includes(key) || optional.includes(key))
  );
}

function text(value: unknown, limit = 1000): value is string {
  return typeof value === 'string' && value.length <= limit && !value.includes('\0');
}

function strings(value: Record<string, unknown>, keys: readonly string[]) {
  return keys.every((key) => text(value[key], key === 'description' ? 32_000 : 1000));
}

function list(value: unknown, check: (item: unknown) => boolean, max = 100) {
  return Array.isArray(value) && value.length <= max && value.every(check);
}

function attributeMap(value: unknown, check: (item: unknown) => boolean) {
  return (
    record(value) &&
    Object.keys(value).length <= 128 &&
    Object.entries(value).every(
      ([key, item]) =>
        /^[a-z0-9][a-z0-9-]{0,63}$/u.test(key) && !unsafeKeys.has(key) && check(item),
    )
  );
}

function validVariant(item: unknown) {
  return (
    shape(
      item,
      [...variantFields, 'components'],
      ['active', 'stockWarehouseId', 'stockQuantity', 'pasteKey'],
    ) &&
    strings(item, variantFields) &&
    (item.active === undefined || typeof item.active === 'boolean') &&
    (item.stockWarehouseId === undefined || text(item.stockWarehouseId, 120)) &&
    (item.stockQuantity === undefined || text(item.stockQuantity, 120)) &&
    (item.pasteKey === undefined || text(item.pasteKey, 120)) &&
    list(
      item.components,
      (part) => shape(part, ['variantId', 'quantity']) && strings(part, ['variantId', 'quantity']),
    )
  );
}

export function assertProductFormDraftSnapshot(
  payload: Record<string, unknown>,
): asserts payload is Prisma.InputJsonObject & { main: { name: string } } {
  if (
    Buffer.byteLength(JSON.stringify(payload)) > productFormDraftMaxBytes ||
    !shape(payload, sections) ||
    !shape(payload.main, mainFields) ||
    !strings(payload.main, mainFields) ||
    !shape(
      payload.settings,
      [...settingsFields, ...settingsLists, ...settingsFlags],
      ['complementIds', 'sourcing'],
    ) ||
    !strings(payload.settings, settingsFields) ||
    !settingsFlags.every(
      (key) => typeof (payload.settings as Record<string, unknown>)[key] === 'boolean',
    ) ||
    !settingsLists.every((key) =>
      list((payload.settings as Record<string, unknown>)[key], (value) => text(value, 120)),
    ) ||
    (payload.settings.sourcing !== undefined &&
      (!shape(payload.settings.sourcing, [
        'supplierIds',
        'preferredSupplierId',
        'preparationDays',
      ]) ||
        !list(payload.settings.sourcing.supplierIds, (value) => text(value, 36)) ||
        (payload.settings.sourcing.preferredSupplierId !== null &&
          !text(payload.settings.sourcing.preferredSupplierId, 36)) ||
        !text(payload.settings.sourcing.preparationDays, 32))) ||
    (payload.settings.complementIds !== undefined &&
      !list(payload.settings.complementIds, (value) => text(value, 120), 24)) ||
    !list(
      payload.attributes,
      (item) => shape(item, ['id', 'key', 'value']) && strings(item, ['id', 'key', 'value']),
    ) ||
    !attributeMap(
      payload.typed,
      (item) =>
        shape(item, ['text'], ['legacyValue']) &&
        text(item.text) &&
        (item.legacyValue === undefined || text(item.legacyValue)),
    ) ||
    !attributeMap(payload.gift, (item) => list(item, (value) => text(value, 120))) ||
    !list(payload.variants, validVariant) ||
    !shape(payload.seo, ['title', 'description', 'canonicalPath', 'noIndex', 'ogMediaId']) ||
    !strings(payload.seo, ['title', 'description', 'canonicalPath']) ||
    typeof payload.seo.noIndex !== 'boolean' ||
    (payload.seo.ogMediaId !== null && !text(payload.seo.ogMediaId, 36))
  ) {
    throw new BadRequestException('ساختار یا حجم دادهٔ پیش‌نویس معتبر نیست.');
  }
}
