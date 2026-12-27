import { OrdersModule } from '../orders/orders.module';
import { CatalogModule } from '../catalog/catalog.module';
import { ShippingPricingModule } from '../shipping/shipping-pricing.module';
import { SocialOrderIntakeService } from './social-order-intake.service';
import { SocialOrderIntakeController } from './social-order-intake.controller';
import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../infrastructure/database/database.module';
import { WalletModule } from '../wallet/wallet.module';
import { MellatPaymentGateway } from './adapters/mellat-payment.gateway';
import { ZarinpalPaymentGateway } from './adapters/zarinpal-payment.gateway';
import { ZibalPaymentGateway } from './adapters/zibal-payment.gateway';
import { IranDargahPaymentGateway } from './adapters/irandargah-payment.gateway';
import { PAYMENT_GATEWAY } from './payment-gateway.port';
import { PaymentGatewaySettingsController } from './payment-gateway-settings.controller';
import { PaymentGatewayInquiryWorker } from './payment-gateway-inquiry.worker';
import { PAYMENT_GATEWAY_REGISTRY, PaymentGatewayRegistry } from './payment-gateway.registry';
import { MellatPaymentCallbackController } from './mellat-payment-callback.controller';
import { MellatPaymentRedirectController } from './mellat-payment-redirect.controller';
import { PaymentInitiationRecoveryController } from './payment-initiation-recovery.controller';
import { PaymentInitiationRecoveryPolicy } from './payment-initiation-recovery-policy';
import { PaymentInitiationRecoveryService } from './payment-initiation-recovery.service';
import { PaymentOperationalObservabilityController } from './payment-operational-observability.controller';
import { PaymentOperationalObservabilityScheduler } from './payment-operational-observability.scheduler';
import { PaymentOperationalObservabilityService } from './payment-operational-observability.service';
import { PaymentReconciliationController } from './payment-reconciliation.controller';
import { PaymentReconciliationService } from './payment-reconciliation.service';
import { PaymentAccountingController } from './payment-accounting.controller';
import { PaymentTransactionsController } from './payment-transactions.controller';
import { PaymentTransactionsService } from './payment-transactions.service';
import { PaymentsController } from './payments.controller';
import { ZibalPaymentCallbackController } from './zibal-payment-callback.controller';
import { PaymentsService } from './payments.service';
import { CardToCardAccountsService } from './card-to-card-accounts.service';
import { SiteSettingsModule } from '../site-settings/site-settings.module';

@Module({
  imports: [
    DatabaseModule,
    WalletModule,
    OrdersModule,
    CatalogModule,
    ShippingPricingModule,
    SiteSettingsModule,
  ],
  controllers: [
    PaymentsController,
    SocialOrderIntakeController,
    PaymentGatewaySettingsController,
    ZibalPaymentCallbackController,
    MellatPaymentCallbackController,
    MellatPaymentRedirectController,
    PaymentInitiationRecoveryController,
    PaymentOperationalObservabilityController,
    PaymentReconciliationController,
    PaymentTransactionsController,
    PaymentAccountingController,
  ],
  providers: [
    PaymentsService,
    SocialOrderIntakeService,
    PaymentGatewayInquiryWorker,
    ZarinpalPaymentGateway,
    ZibalPaymentGateway,
    IranDargahPaymentGateway,
    MellatPaymentGateway,
    PaymentGatewayRegistry,
    PaymentInitiationRecoveryPolicy,
    PaymentInitiationRecoveryService,
    PaymentOperationalObservabilityService,
    PaymentOperationalObservabilityScheduler,
    PaymentReconciliationService,
    PaymentTransactionsService,
    CardToCardAccountsService,
    {
      provide: PAYMENT_GATEWAY_REGISTRY,
      useExisting: PaymentGatewayRegistry,
    },
    {
      provide: PAYMENT_GATEWAY,
      useExisting: PaymentGatewayRegistry,
    },
  ],
})
export class PaymentsModule {}
