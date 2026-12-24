import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DatabaseModule } from '../../infrastructure/database/database.module';
import { DisabledShippingProvider } from './adapters/disabled-shipping.provider';
import { PostexShippingProvider } from './adapters/postex-shipping.provider';
import { SHIPPING_PROVIDER, type ShippingProvider } from './shipping-provider.port';
import { ShipmentTrackingViewController } from './shipment-tracking-view.controller';
import { ShipmentTrackingViewService } from './shipment-tracking-view.service';
import { ShippingController } from './shipping.controller';
import { ShippingPricingModule } from './shipping-pricing.module';
import { ShippingTrackingScheduler } from './shipping-tracking.scheduler';
import { ShippingService } from './shipping.service';

@Module({
  imports: [DatabaseModule, ShippingPricingModule],
  exports: [ShippingService],
  controllers: [ShippingController, ShipmentTrackingViewController],
  providers: [
    ShippingService,
    ShipmentTrackingViewService,
    ShippingTrackingScheduler,
    DisabledShippingProvider,
    PostexShippingProvider,
    {
      provide: SHIPPING_PROVIDER,
      inject: [ConfigService, DisabledShippingProvider, PostexShippingProvider],
      useFactory: (
        config: ConfigService,
        disabledProvider: DisabledShippingProvider,
        postexProvider: PostexShippingProvider,
      ): ShippingProvider =>
        config.get<string>('SHIPPING_PROVIDER', 'disabled') === 'postex'
          ? postexProvider
          : disabledProvider,
    },
  ],
})
export class ShippingModule {}
