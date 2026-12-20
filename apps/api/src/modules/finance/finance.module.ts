import { Global, Module } from '@nestjs/common';
import { DatabaseModule } from '../../infrastructure/database/database.module';
import { WalletModule } from '../wallet/wallet.module';
import { FinanceJournalService } from './finance-journal.service';
import { FinancialReportingController } from './financial-reporting.controller';
import { FinancialReportingService } from './financial-reporting.service';
import { OrderCostsController } from './order-costs.controller';
import { OrderCostsService } from './order-costs.service';
import { PaymentRefundsController } from './payment-refunds.controller';
import { PaymentRefundsService } from './payment-refunds.service';
import { OrderFinanceController } from './order-finance.controller';
import { OrderFinanceService } from './order-finance.service';
import { SupplierCreditsController } from './supplier-credits.controller';
import { SupplierCreditsService } from './supplier-credits.service';
import { SupplierPayablesController } from './supplier-payables.controller';
import { SupplierPayablesService } from './supplier-payables.service';
import { SupplierSettlementsController } from './supplier-settlements.controller';
import { SupplierSettlementsService } from './supplier-settlements.service';

@Global()
@Module({
  imports: [DatabaseModule, WalletModule],
  controllers: [
    SupplierPayablesController,
    SupplierSettlementsController,
    OrderFinanceController,
    PaymentRefundsController,
    SupplierCreditsController,
    FinancialReportingController,
    OrderCostsController,
  ],
  providers: [
    FinanceJournalService,
    SupplierPayablesService,
    SupplierSettlementsService,
    OrderFinanceService,
    PaymentRefundsService,
    SupplierCreditsService,
    FinancialReportingService,
    OrderCostsService,
  ],
  exports: [OrderFinanceService, OrderCostsService, FinanceJournalService],
})
export class FinanceModule {}
