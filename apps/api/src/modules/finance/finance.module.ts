import { Global, Module } from '@nestjs/common';
import { DatabaseModule } from '../../infrastructure/database/database.module';
import { PaymentAccountingService } from '../payments/payment-accounting.service';
import { WalletModule } from '../wallet/wallet.module';
import { FinanceAccountsController } from './finance-accounts.controller';
import { FinanceAccountsService } from './finance-accounts.service';
import { FinanceDocumentsController } from './finance-documents.controller';
import { FinanceDocumentsService } from './finance-documents.service';
import { FinanceJournalService } from './finance-journal.service';
import { SaleRecognitionService } from './sale-recognition.service';
import { FinanceOpeningController } from './finance-opening.controller';
import { FinanceOpeningService } from './finance-opening.service';
import { FinanceOpeningTransitionService } from './finance-opening-transition.service';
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
import { SupplierTransfersController } from './supplier-transfers.controller';
import { SupplierTransfersService } from './supplier-transfers.service';
import { PlatingExpensesController } from './plating-expenses.controller';
import { PlatingExpensesService } from './plating-expenses.service';
import { CurrentExpensesController } from './current-expenses.controller';
import { CurrentExpensesService } from './current-expenses.service';
import { ExpenseCategoriesService } from './expense-categories.service';
import { FinanceCashFlowController } from './finance-cash-flow.controller';
import { FinanceCashFlowService } from './finance-cash-flow.service';
import { FinanceManualMovementsService } from './finance-manual-movements.service';
import { RefundQueueController } from './refund-queue.controller';
import { RefundQueueService } from './refund-queue.service';
import { PeriodAccountingController } from './period-accounting.controller';
import { PeriodAccountingService } from './period-accounting.service';

import { FinanceReportsV2Service } from './finance-reports-v2.service';
import { FinanceReportsV2Controller } from './finance-reports-v2.controller';

import { MarketRateProviders } from './market-rates/market-rate-providers';
import { MarketRatesController } from './market-rates/market-rates.controller';
import { MarketRatesService } from './market-rates/market-rates.service';

import { FinanceFundsController } from './funds/finance-funds.controller';
import { FinanceFundsService } from './funds/finance-funds.service';
import { FundAllocationsService } from './funds/fund-allocations.service';
import { FundOverviewService } from './funds/fund-overview.service';

import { FundMovementsController } from './funds/fund-movements.controller';
import { FundMovementsService } from './funds/fund-movements.service';

@Global()
@Module({
  imports: [DatabaseModule, WalletModule],
  controllers: [
    FinanceAccountsController,
    FinanceOpeningController,
    FinanceDocumentsController,
    SupplierPayablesController,
    SupplierSettlementsController,
    OrderFinanceController,
    PaymentRefundsController,
    SupplierCreditsController,
    FinancialReportingController,
    OrderCostsController,
    SupplierTransfersController,
    PlatingExpensesController,
    CurrentExpensesController,
    FinanceCashFlowController,
    RefundQueueController,
    PeriodAccountingController,
    FinanceReportsV2Controller,
    MarketRatesController,
    FinanceFundsController,
    FundMovementsController,
  ],
  providers: [
    FinanceAccountsService,
    FinanceOpeningService,
    FinanceOpeningTransitionService,
    PaymentAccountingService,
    FinanceDocumentsService,
    FinanceJournalService,
    SaleRecognitionService,
    SupplierPayablesService,
    SupplierSettlementsService,
    SupplierTransfersService,
    PlatingExpensesService,
    CurrentExpensesService,
    ExpenseCategoriesService,
    FinanceCashFlowService,
    FinanceManualMovementsService,
    RefundQueueService,
    PeriodAccountingService,
    FinanceReportsV2Service,
    MarketRateProviders,
    MarketRatesService,
    FinanceFundsService,
    FundAllocationsService,
    FundOverviewService,
    FundMovementsService,
    OrderFinanceService,
    PaymentRefundsService,
    SupplierCreditsService,
    FinancialReportingService,
    OrderCostsService,
  ],
  exports: [
    PaymentAccountingService,
    MarketRatesService,
    OrderFinanceService,
    OrderCostsService,
    FinanceJournalService,
    SaleRecognitionService,
    FinanceAccountsService,
    FinanceDocumentsService,
  ],
})
export class FinanceModule {}
