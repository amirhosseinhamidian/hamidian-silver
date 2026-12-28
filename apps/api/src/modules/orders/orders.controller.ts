import { OrderStockSourceDto, SetOrderStockSourceDto } from './dto/set-order-stock-source.dto';
import {
  OrderItemRemovalResultDto,
  RemoveOrderItemDto,
  ReplaceOrderItemDto,
} from './dto/replace-order-item.dto';
import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  StreamableFile,
} from '@nestjs/common';
import { ApiCreatedResponse, ApiExtraModels, ApiOkResponse, ApiProduces } from '@nestjs/swagger';
import { CurrentPrincipal } from '../auth/current-principal.decorator';
import { Public } from '../auth/public.decorator';
import type { AuthenticatedPrincipal } from '../authorization/authorization.types';
import { RequirePermissions } from '../authorization/permissions.decorator';
import { PERMISSION_CODES } from '../authorization/rbac.constants';
import { CancelOrderDto } from './dto/cancel-order.dto';
import { CartReviewDto, CartReviewItemDto } from './dto/cart-recovery.dto';
import {
  CreateOrderDto,
  CreateOrderItemDto,
  PromotionEstimateRequestDto,
} from './dto/create-order.dto';
import { CheckoutPriceQuoteDto, PromotionEstimateDto } from '../promotions/dto/promotion.dto';
import { PurchaseRewardEstimateDto, WalletPreviewDto } from '../wallet/dto/customer-wallet.dto';
import {
  CustomerOrderCountDto,
  CustomerOrderDetailDto,
  CustomerOrderSummaryDto,
} from './dto/customer-order-response.dto';
import {
  AdminListOrdersQueryDto,
  AdminOrderOverviewDto,
  AdminOrderOverviewQueryDto,
  ListOrdersQueryDto,
} from './dto/list-orders-query.dto';
import {
  CreateSocialOrderDto,
  SocialCustomerLookupDto,
  SocialCustomerLookupInputDto,
  SocialOrderPreferencesDto,
  SocialOrderResultDto,
} from './dto/social-order.dto';
import { UpdateOrderStatusDto } from './dto/update-order-status.dto';
import { OrdersService } from './orders.service';

@Controller('orders')
export class OrdersController {
  constructor(private readonly ordersService: OrdersService) {}

  @Post()
  @ApiCreatedResponse({ type: CustomerOrderDetailDto })
  createOrder(@CurrentPrincipal() principal: AuthenticatedPrincipal, @Body() dto: CreateOrderDto) {
    return this.ordersService.createOrder(principal.userId, dto);
  }

  @Post('social')
  @RequirePermissions(PERMISSION_CODES.ORDERS_SOCIAL_WRITE)
  @ApiCreatedResponse({ type: SocialOrderResultDto })
  createSocialOrder(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Body() dto: CreateSocialOrderDto,
  ) {
    return this.ordersService.createSocialOrder(principal.userId, dto);
  }

  @Post('social/customer-lookup')
  @HttpCode(200)
  @RequirePermissions(PERMISSION_CODES.ORDERS_SOCIAL_WRITE)
  @Header('Cache-Control', 'private, no-store')
  @ApiOkResponse({ type: SocialCustomerLookupDto })
  lookupSocialCustomer(@Body() dto: SocialCustomerLookupInputDto) {
    return this.ordersService.lookupSocialCustomer(dto.phone);
  }

  @Patch('social/:orderId/preferences')
  @RequirePermissions(PERMISSION_CODES.ORDERS_SOCIAL_WRITE)
  @ApiOkResponse({ type: SocialOrderResultDto })
  updateSocialOrderPreferences(
    @Param('orderId', new ParseUUIDPipe({ version: '4' })) orderId: string,
    @Body() dto: SocialOrderPreferencesDto,
  ) {
    return this.ordersService.updateSocialOrderSms(orderId, dto.customerSmsEnabled);
  }

  @Post('promotion-estimate')
  @Public()
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @ApiOkResponse({ type: PromotionEstimateDto })
  estimate(@Body() dto: PromotionEstimateRequestDto): Promise<PromotionEstimateDto> {
    return this.ordersService.estimatePromotions(dto.items);
  }

  @Post('cart-review')
  @Public()
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @ApiExtraModels(CartReviewItemDto)
  @ApiOkResponse({ type: CartReviewDto })
  reviewCart(@Body() dto: PromotionEstimateRequestDto): Promise<CartReviewDto> {
    return this.ordersService.reviewCart(dto.items);
  }

  @Post('wallet-estimate')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  @ApiOkResponse({ type: WalletPreviewDto })
  estimateWallet(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Body() dto: PromotionEstimateRequestDto,
  ): Promise<WalletPreviewDto> {
    return this.ordersService.estimateWallet(principal.userId, dto.items);
  }

  @Post('price-quote')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @ApiOkResponse({ type: CheckoutPriceQuoteDto })
  quote(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Body() dto: CreateOrderDto,
  ): Promise<CheckoutPriceQuoteDto> {
    return this.ordersService.quotePrice(principal.userId, dto);
  }

  @Post('purchase-reward-estimate')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  @ApiOkResponse({ type: PurchaseRewardEstimateDto })
  estimatePurchaseReward(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Body() item: CreateOrderItemDto,
  ) {
    return this.ordersService.estimatePurchaseReward(principal.userId, item);
  }

  @Post('checkout-purchase-reward-estimate')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  @ApiOkResponse({ type: PurchaseRewardEstimateDto })
  estimateCheckoutPurchaseReward(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Body() dto: CreateOrderDto,
  ): Promise<PurchaseRewardEstimateDto> {
    return this.ordersService.estimateCheckoutPurchaseReward(principal.userId, dto);
  }

  @Post('purchase-reward-estimate/public')
  @Public()
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @ApiOkResponse({ type: PurchaseRewardEstimateDto })
  estimatePublicPurchaseReward(@Body() item: CreateOrderItemDto) {
    return this.ordersService.estimatePurchaseReward(null, item);
  }

  @Get('me')
  @ApiOkResponse({ type: CustomerOrderSummaryDto, isArray: true })
  listMyOrders(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Query() query: ListOrdersQueryDto,
  ) {
    return this.ordersService.listMyOrders(principal.userId, query);
  }

  @Get('me/count')
  @ApiOkResponse({ type: CustomerOrderCountDto })
  countMyOrders(@CurrentPrincipal() principal: AuthenticatedPrincipal) {
    return this.ordersService.countMyOrders(principal.userId);
  }

  @Get('me/:orderId')
  @ApiOkResponse({ type: CustomerOrderDetailDto })
  getMyOrder(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('orderId', new ParseUUIDPipe({ version: '4' })) orderId: string,
  ) {
    return this.ordersService.getMyOrder(principal.userId, orderId);
  }

  @Get('me/:orderId/invoice')
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Robots-Tag', 'noindex, nofollow')
  @ApiProduces('application/pdf')
  @ApiOkResponse({ schema: { type: 'string', format: 'binary' } })
  async getMyInvoice(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('orderId', new ParseUUIDPipe({ version: '4' })) orderId: string,
  ) {
    return this.invoiceFile(orderId, principal.userId);
  }

  @Get(':orderId/invoice')
  @RequirePermissions(PERMISSION_CODES.ORDERS_READ, PERMISSION_CODES.FINANCE_READ)
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Robots-Tag', 'noindex, nofollow')
  @ApiProduces('application/pdf')
  @ApiOkResponse({ schema: { type: 'string', format: 'binary' } })
  async getAdminInvoice(@Param('orderId', new ParseUUIDPipe({ version: '4' })) orderId: string) {
    return this.invoiceFile(orderId, null);
  }

  private async invoiceFile(orderId: string, ownerUserId: string | null) {
    const { data, orderNumber } = await this.ordersService.exportInvoice(orderId, ownerUserId);
    const filename = orderNumber.replace(/[^\w-]/g, '_');
    return new StreamableFile(data, {
      type: 'application/pdf',
      length: data.length,
      disposition: `inline; filename="invoice-${filename}.pdf"`,
    });
  }

  @Post('me/:orderId/cancel')
  @ApiOkResponse({ type: CustomerOrderDetailDto })
  cancelMyOrder(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('orderId', new ParseUUIDPipe({ version: '4' })) orderId: string,
    @Body() dto: CancelOrderDto,
  ) {
    return this.ordersService.cancelMyOrder(principal.userId, orderId, dto);
  }

  @Get()
  @RequirePermissions(PERMISSION_CODES.ORDERS_READ)
  listOrders(
    @Query() query: AdminListOrdersQueryDto,
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
  ) {
    return this.ordersService.listOrders(query, this.orderReadAccess(principal));
  }

  @Get('overview')
  @RequirePermissions(PERMISSION_CODES.ORDERS_READ)
  @Header('Cache-Control', 'private, no-store')
  @ApiOkResponse({ type: AdminOrderOverviewDto })
  orderOverview(
    @Query() query: AdminOrderOverviewQueryDto,
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
  ) {
    return this.ordersService.orderOverview(query, this.orderReadAccess(principal));
  }

  private orderReadAccess(principal: AuthenticatedPrincipal) {
    const has = (permission: (typeof principal.permissionCodes)[number]) =>
      principal.permissionCodes.includes(permission);
    return {
      finance: has(PERMISSION_CODES.FINANCE_READ),
      receiptReview: has(PERMISSION_CODES.ORDERS_STATUS_WRITE),
      recordReceipt:
        has(PERMISSION_CODES.ORDERS_SOCIAL_WRITE) && has(PERMISSION_CODES.FINANCE_ACCOUNTS_SELECT),
    };
  }

  @Patch(':orderId/status')
  @RequirePermissions(PERMISSION_CODES.ORDERS_STATUS_WRITE)
  updateStatus(
    @Param('orderId', new ParseUUIDPipe({ version: '4' })) orderId: string,
    @Body() dto: UpdateOrderStatusDto,
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
  ) {
    return this.ordersService.updateStatus(orderId, dto, principal.userId);
  }

  @Post(':orderId/items/:itemId/stock-source')
  @RequirePermissions(PERMISSION_CODES.ORDERS_STATUS_WRITE, PERMISSION_CODES.INVENTORY_WRITE)
  @ApiCreatedResponse({ type: OrderStockSourceDto })
  setStockSource(
    @Param('orderId', new ParseUUIDPipe({ version: '4' })) orderId: string,
    @Param('itemId', new ParseUUIDPipe({ version: '4' })) itemId: string,
    @Body() dto: SetOrderStockSourceDto,
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
  ) {
    return this.ordersService.setOrderStockSource(orderId, itemId, principal.userId, dto);
  }

  @Post(':orderId/items/:itemId/removal')
  @ApiCreatedResponse({ type: OrderItemRemovalResultDto })
  @RequirePermissions(PERMISSION_CODES.ORDERS_CANCEL)
  removeOrderItem(
    @Param('orderId', new ParseUUIDPipe({ version: '4' })) orderId: string,
    @Param('itemId', new ParseUUIDPipe({ version: '4' })) itemId: string,
    @Body() dto: RemoveOrderItemDto,
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
  ) {
    return this.ordersService.removeOrderItem(orderId, itemId, principal.userId, dto);
  }

  @Post(':orderId/items/:itemId/replacement')
  @RequirePermissions(PERMISSION_CODES.ORDERS_STATUS_WRITE)
  replaceOrderItem(
    @Param('orderId', new ParseUUIDPipe({ version: '4' })) orderId: string,
    @Param('itemId', new ParseUUIDPipe({ version: '4' })) itemId: string,
    @Body() dto: ReplaceOrderItemDto,
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
  ) {
    return this.ordersService.replaceOrderItem(orderId, itemId, principal.userId, dto);
  }

  @Post(':orderId/cancel')
  @RequirePermissions(PERMISSION_CODES.ORDERS_CANCEL)
  cancelOrder(
    @Param('orderId', new ParseUUIDPipe({ version: '4' })) orderId: string,
    @Body() dto: CancelOrderDto,
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
  ) {
    return this.ordersService.cancelOrder(orderId, dto, principal.userId);
  }
}
