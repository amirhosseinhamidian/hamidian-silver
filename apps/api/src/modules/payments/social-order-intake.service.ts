import { createHash } from 'node:crypto';
import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import { attachHumanAuditEvent } from '../audit/audit-event';
import { OrdersService } from '../orders/orders.service';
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
    actor: { userId: string; canConfirm: boolean },
    file?: PaymentReceiptUpload,
  ): Promise<SocialOrderIntakeResultDto> {
    const receipt = input.receipt;
    if (Boolean(receipt) !== Boolean(file)) {
      throw new BadRequestException('برای ثبت رسید، تصویر و اطلاعات دریافت را وارد کنید.');
    }
    const bankReference = receipt?.bankReference?.trim();
    if (Boolean(bankReference) !== Boolean(receipt?.receivedAt)) {
      throw new BadRequestException(
        'برای تأیید هم‌زمان، مرجع بانک و زمان وصول را با هم وارد کنید.',
      );
    }
    const canConfirm = actor.canConfirm;
    const fingerprint = createHash('sha256')
      .update(
        JSON.stringify([
          input.duplicateReason?.trim(),
          receipt?.requestId.toLowerCase(),
          receipt?.accountId.toLowerCase(),
          receipt?.amountToman,
          bankReference,
          receipt?.receivedAt,
        ]),
      )
      .update(file?.buffer ?? Buffer.alloc(0))
      .digest('hex');
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SET LOCAL TIME ZONE 'UTC'`;
      const order = await this.orders.createSocialOrder(actor.userId, input.order, {
        tx,
        silent: Boolean(bankReference),
        duplicateReason: input.duplicateReason,
        canRepeat: canConfirm,
        requestFingerprint: fingerprint,
      });
      if (!receipt)
        return Object.assign(order, await this.orders.socialReceiptAmounts(tx, order.id), {
          receiptStatus: null,
        });
      const stored = await this.payments.submitSocialCardToCardReceipt(
        order.id,
        receipt.requestId.toLowerCase(),
        file,
        {
          tx,
          amountToman: receipt.amountToman,
          accountId: receipt.accountId.toLowerCase(),
          silent: Boolean(bankReference),
        },
      );
      if (bankReference && receipt.receivedAt) {
        await this.payments.confirmCardToCardReceipt(
          stored.attemptId,
          actor.userId,
          {
            accountId: receipt.accountId,
            amountToman: receipt.amountToman,
            bankReference,
            receivedAt: receipt.receivedAt,
          },
          tx,
        );
      }
      const totals = await this.orders.socialReceiptAmounts(tx, order.id);
      if (bankReference)
        await this.orders.enqueueSocialRegistration(tx, order.id, {
          receivedToman: totals.receivedToman,
          balanceToman: totals.balanceToman,
        });
      return attachHumanAuditEvent(
        { ...totals, receiptStatus: bankReference ? 'VERIFIED' : stored.status },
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
