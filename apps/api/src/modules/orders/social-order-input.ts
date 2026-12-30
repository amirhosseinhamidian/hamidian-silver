import { BadRequestException } from '@nestjs/common';
import { OrderShippingPriority } from '../../generated/prisma/enums';
import { normalizeIranianMobile } from '../auth/phone-normalizer';
import type { CreateSocialOrderDto, SocialOrderItemDto } from './dto/social-order.dto';
import { asTehranDay, dateForDay, isValidDay } from './order-planning-calendar';
import { socialOrderFieldErrors } from './social-order-fields';

export function normalizeSocialOrder(dto: CreateSocialOrderDto) {
  const { customer, shippingAddress } = dto;
  const items = dto.items.map((item, index) =>
    normalizeSocialOrderItem(item, `order.items.${index}`),
  );
  const socialOrderDate = dto.socialOrderDate;
  if (
    socialOrderDate &&
    (!isValidDay(socialOrderDate) || socialOrderDate > asTehranDay(new Date()))
  ) {
    throw socialOrderFieldErrors({
      'order.socialOrderDate': 'تاریخ ثبت باید معتبر و حداکثر امروز باشد.',
    });
  }
  return {
    requestId: dto.requestId.toLowerCase(),
    channel: dto.channel,
    ...(socialOrderDate ? { socialOrderDate: dateForDay(socialOrderDate) } : {}),
    customer: {
      phone: mobile(customer.phone, 'order.customer.phone'),
      firstName: required(customer.firstName, 'نام مشتری', 'order.customer.firstName'),
      lastName: required(customer.lastName, 'نام خانوادگی مشتری', 'order.customer.lastName'),
    },
    shippingAddress: {
      recipientName: required(
        shippingAddress.recipientName,
        'نام گیرنده',
        'order.shippingAddress.recipientName',
      ),
      phone: mobile(shippingAddress.phone, 'order.shippingAddress.phone'),
      province: required(shippingAddress.province, 'استان', 'order.shippingAddress.province'),
      city: required(shippingAddress.city, 'شهر', 'order.shippingAddress.city'),
      addressLine: required(
        shippingAddress.addressLine,
        'نشانی',
        'order.shippingAddress.addressLine',
      ),
      postalCode: shippingAddress.postalCode ?? null,
    },
    shippingCarrierId: dto.shippingCarrierId.toLowerCase(),
    shippingPriority: dto.shippingPriority ?? OrderShippingPriority.NORMAL,
    customerSmsEnabled: dto.customerSmsEnabled ?? true,
    socialContact: trimmed(dto.socialContact),
    customerNote: trimmed(dto.customerNote),
    ...(dto.discountToman ? { discountToman: dto.discountToman } : {}),
    items,
  };
}

export function normalizeSocialOrderItem(item: SocialOrderItemDto, field = 'item') {
  const weight = item.unitWeightGrams;
  if ((weight != null && !(Number(weight) > 0)) || (item.source === 'MANUAL' && !weight)) {
    throw socialOrderFieldErrors({
      [`${field}.unitWeightGrams`]: 'وزن واحد باید بیشتر از صفر باشد.',
    });
  }
  const unitWeightGrams = weight == null ? undefined : String(Number(weight));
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
      input.unitSalePriceToman === undefined ||
      !input.supplierId
    ) {
      throw socialOrderFieldErrors({
        ...(item.variantId
          ? { [`${field}.variantId`]: 'قلم دستی به تنوع کاتالوگ وصل نمی‌شود.' }
          : {}),
        ...(!item.name ? { [`${field}.name`]: 'نام قلم دستی لازم است.' } : {}),
        ...(input.unitSalePriceToman === undefined
          ? { [`${field}.unitSalePriceToman`]: 'مبلغ فروش قلم دستی لازم است.' }
          : {}),
        ...(!input.supplierId
          ? { [`${field}.supplierId`]: 'تأمین‌کنندهٔ قلم دستی لازم است.' }
          : {}),
      });
    }
    return {
      ...input,
      source: item.source,
      name: required(item.name, 'نام قلم', `${field}.name`),
      unitWeightGrams,
      sizeLabel: trimmed(item.sizeLabel),
      imageMediaId: item.imageMediaId?.toLowerCase(),
    };
  }
  if (!item.variantId || item.name != null || item.imageMediaId != null || item.sizeLabel != null) {
    throw socialOrderFieldErrors({
      [`${field}.variantId`]: 'تنوع معتبر را از کاتالوگ انتخاب کنید.',
    });
  }
  return {
    ...input,
    source: item.source,
    variantId: item.variantId.toLowerCase(),
    unitWeightGrams,
  };
}

function mobile(value: string, field: string) {
  try {
    return normalizeIranianMobile(value);
  } catch (error) {
    if (!(error instanceof BadRequestException)) throw error;
    throw socialOrderFieldErrors({ [field]: 'شمارهٔ همراه ایران را درست وارد کنید.' });
  }
}

function required(value: string, label: string, field: string) {
  const clean = trimmed(value);
  if (!clean) throw socialOrderFieldErrors({ [field]: `${label} لازم است.` });
  return clean;
}

function trimmed(value: string | null | undefined) {
  const clean = value?.trim() || null;
  if (clean?.includes('\0')) throw new BadRequestException('متن واردشده معتبر نیست.');
  return clean;
}
