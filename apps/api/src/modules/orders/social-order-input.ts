import { BadRequestException } from '@nestjs/common';
import { OrderShippingPriority } from '../../generated/prisma/enums';
import { normalizeIranianMobile } from '../auth/phone-normalizer';
import type { CreateSocialOrderDto, SocialOrderItemDto } from './dto/social-order.dto';

export function normalizeSocialOrder(dto: CreateSocialOrderDto) {
  const { customer, shippingAddress } = dto;
  const items = dto.items.map(normalizeSocialOrderItem);
  return {
    requestId: dto.requestId.toLowerCase(),
    channel: dto.channel,
    customer: {
      phone: normalizeIranianMobile(customer.phone),
      firstName: required(customer.firstName, 'نام مشتری'),
      lastName: required(customer.lastName, 'نام خانوادگی مشتری'),
    },
    shippingAddress: {
      recipientName: required(shippingAddress.recipientName, 'نام گیرنده'),
      phone: normalizeIranianMobile(shippingAddress.phone),
      province: required(shippingAddress.province, 'استان'),
      city: required(shippingAddress.city, 'شهر'),
      addressLine: required(shippingAddress.addressLine, 'نشانی'),
      postalCode: shippingAddress.postalCode,
    },
    shippingCarrierId: dto.shippingCarrierId.toLowerCase(),
    shippingPriority: dto.shippingPriority ?? OrderShippingPriority.NORMAL,
    customerSmsEnabled: dto.customerSmsEnabled ?? true,
    socialContact: trimmed(dto.socialContact),
    customerNote: trimmed(dto.customerNote),
    items,
  };
}

export function normalizeSocialOrderItem(item: SocialOrderItemDto) {
  const input = {
    quantity: item.quantity,
    supplierId: item.supplierId?.toLowerCase(),
    unitSupplierPriceToman: item.unitSupplierPriceToman ?? undefined,
    supplierPreparationDays: item.supplierPreparationDays ?? undefined,
    unitSalePriceToman: item.unitSalePriceToman ?? undefined,
    platingType: item.platingType ?? undefined,
  };
  if (item.source === 'MANUAL') {
    if (
      item.variantId ||
      !item.name ||
      !item.unitWeightGrams ||
      +item.unitWeightGrams <= 0 ||
      input.unitSalePriceToman === undefined ||
      !input.supplierId
    ) {
      throw new BadRequestException(
        'برای قلم دستی، نام، وزن مثبت، مبلغ فروش و تأمین‌کننده لازم است.',
      );
    }
    return {
      ...input,
      source: item.source,
      name: required(item.name, 'نام قلم'),
      unitWeightGrams: String(Number(item.unitWeightGrams)),
      sizeLabel: trimmed(item.sizeLabel),
      imageMediaId: item.imageMediaId?.toLowerCase(),
    };
  }
  if (
    !item.variantId ||
    item.name != null ||
    item.unitWeightGrams != null ||
    item.imageMediaId != null ||
    item.sizeLabel != null
  ) {
    throw new BadRequestException('مشخصات قلم کاتالوگی از واریانت انتخابی خوانده می‌شود.');
  }
  return { ...input, source: item.source, variantId: item.variantId.toLowerCase() };
}

function required(value: string, label: string) {
  const clean = trimmed(value);
  if (!clean) throw new BadRequestException(`${label} لازم است.`);
  return clean;
}

function trimmed(value: string | null | undefined) {
  const clean = value?.trim() || null;
  if (clean?.includes('\0')) throw new BadRequestException('متن واردشده معتبر نیست.');
  return clean;
}
