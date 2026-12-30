import { createHash } from 'node:crypto';
import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import { attachHumanAuditEvent } from '../audit/audit-event';
import { bankReference as validateBankReference } from '../finance/finance-bank-reference';
import { asTehranDay } from '../orders/order-planning-calendar';
import type { UpdateSocialOrderDiscountDto } from '../orders/dto/social-order.dto';
import { OrdersService } from '../orders/orders.service';
import { socialOrderFieldErrors } from '../orders/social-order-fields';
import { ShippingCarriersService } from '../shipping/shipping-carriers.service';
import type {
  SocialOrderIntakeDto,
  SocialOrderIntakeResultDto,
} from './dto/social-order-intake.dto';
import { PaymentsService, type PaymentReceiptUpload } from './payments.service';

@Injectable()
export class SocialOrderIntakeService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly orders: OrdersService,
    private readonly payments: PaymentsService,
    private readonly carriers: ShippingCarriersService,
  ) {}

  updateDiscount(orderId: string, actorUserId: string, dto: UpdateSocialOrderDiscountDto) {
    return this.payments.updateSocialOrderDiscount(orderId, actorUserId, dto);
  }

  async options() {
    const [suppliers, carriers] = await Promise.all([
      this.prisma.supplier.findMany({
        where: { isActive: true, deletedAt: null },
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        select: { id: true, name: true, preparationDays: true },
      }),
      this.carriers.listActive(),
    ]);
    return { suppliers, carriers: carriers.map(({ id, name }) => ({ id, name })) };
  }

  async catalog(q: string) {
    const query = q.trim();
    if (query.length < 2) return [];
    const includes = { contains: query, mode: 'insensitive' } as const;
    const variants = await this.prisma.productVariant.findMany({
      where: {
        isActive: true,
        deletedAt: null,
        product: { status: 'ACTIVE', deletedAt: null },
        AND: [
          { OR: [{ sku: includes }, { name: includes }, { product: { name: includes } }] },
          {
            OR: [
              { salePriceToman: { gt: 0 } },
              { salePriceToman: null, product: { salePriceToman: { gt: 0 } } },
            ],
          },
        ],
      },
      take: 30,
      orderBy: [{ product: { name: 'asc' } }, { sku: 'asc' }],
      select: {
        id: true,
        name: true,
        sku: true,
        salePriceToman: true,
        weightGrams: true,
        platingEligible: true,
        size: { select: { label: true } },
        platingOptions: {
          where: { isActive: true, platingRate: { isActive: true } },
          select: { platingRate: { select: { type: true } } },
        },
        product: {
          select: {
            name: true,
            salePriceToman: true,
            supplierPreparationDays: true,
            suppliers: {
              where: { isActive: true, supplier: { isActive: true, deletedAt: null } },
              orderBy: [{ isPreferred: 'desc' }, { updatedAt: 'desc' }, { supplierId: 'asc' }],
              take: 1,
              select: { supplierId: true },
            },
          },
        },
      },
    });
    return variants.map(
      ({ product, weightGrams, size, platingOptions, platingEligible, ...variant }) => ({
        ...variant,
        productName: product.name,
        unitSalePriceToman: variant.salePriceToman ?? product.salePriceToman,
        weightGrams: weightGrams?.toString() ?? null,
        sizeLabel: size?.label ?? null,
        supplierId: product.suppliers[0]?.supplierId ?? null,
        supplierPreparationDays: product.supplierPreparationDays,
        platingTypes: platingEligible
          ? platingOptions.map(({ platingRate }) => platingRate.type)
          : [],
      }),
    );
  }

  async create(
    input: SocialOrderIntakeDto,
    actorUserId: string,
    file?: PaymentReceiptUpload,
  ): Promise<SocialOrderIntakeResultDto> {
    const receipt = input.receipt;
    if (!file) throw socialOrderFieldErrors({ 'receipt.file': 'تصویر بانکی را انتخاب کنید.' });
    const bankReference = receipt.bankReference?.trim() || undefined;
    if (bankReference) {
      try {
        validateBankReference(bankReference);
      } catch (error) {
        if (!(error instanceof BadRequestException)) throw error;
        throw socialOrderFieldErrors({
          'receipt.bankReference': 'مرجع گردش بانک را با حروف انگلیسی، رقم یا خط تیره وارد کنید.',
        });
      }
    }
    const receivedAt = new Date(receipt.receivedAt);
    if (!Number.isFinite(+receivedAt) || receivedAt > new Date()) {
      throw socialOrderFieldErrors({
        'order.socialOrderDate': 'زمان سفارش و وصول باید حداکثر زمان فعلی باشد.',
      });
    }
    if (input.order.socialOrderDate && asTehranDay(receivedAt) !== input.order.socialOrderDate) {
      throw socialOrderFieldErrors({
        'order.socialOrderDate': 'زمان وصول باید متعلق به روز انتخاب‌شدهٔ سفارش باشد.',
      });
    }
    const fingerprint = createHash('sha256')
      .update(
        JSON.stringify([
          input.duplicateReason?.trim(),
          receipt.requestId.toLowerCase(),
          receipt.accountId.toLowerCase(),
          receipt.amountToman,
          bankReference,
          receipt.receivedAt,
        ]),
      )
      .update(file.buffer)
      .digest('hex');
    const imageDigest = createHash('sha256').update(file.buffer).digest('hex');
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SET LOCAL TIME ZONE 'UTC'`;
      const order = await this.orders.createSocialOrder(actorUserId, input.order, {
        tx,
        silent: true,
        duplicateReason: input.duplicateReason,
        canRepeat: true,
        requestFingerprint: fingerprint,
      });
      if (receipt.amountToman > order.grandTotalToman) {
        throw socialOrderFieldErrors({
          'receipt.amountToman': 'مبلغ دریافتی نباید از مبلغ نهایی پس از تخفیف بیشتر باشد.',
        });
      }
      const stored = await this.payments.submitSocialCardToCardReceipt(
        order.id,
        receipt.requestId.toLowerCase(),
        file,
        {
          tx,
          amountToman: receipt.amountToman,
          accountId: receipt.accountId.toLowerCase(),
          silent: true,
          fieldErrors: true,
        },
      );
      await this.payments.confirmCardToCardReceipt(
        stored.attemptId,
        actorUserId,
        {
          accountId: receipt.accountId,
          amountToman: receipt.amountToman,
          bankReference,
          receivedAt: receipt.receivedAt,
        },
        { tx, imageDigest },
      );
      const totals = await this.orders.socialReceiptAmounts(tx, order.id);
      return attachHumanAuditEvent(
        { ...totals, receiptStatus: 'VERIFIED' as const },
        {
          title: `ثبت سفارش سوشال ${order.orderNumber} و رسید بانکی`,
          operationType: 'CREATE',
          entityName: order.orderNumber,
          changes: [],
        },
      );
    });
  }
}
