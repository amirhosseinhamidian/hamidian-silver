import type { PaymentReconciliationService } from './payment-reconciliation.service';
import { PaymentReconciliationController } from './payment-reconciliation.controller';
import type { PaymentsService } from './payments.service';

describe('PaymentReconciliationController', () => {
  it('resolves an external refund with the authenticated Manager as actor', async () => {
    const service = {
      resolveExternalRefund: jest.fn().mockResolvedValue({
        status: 'RESOLVED',
      }),
    };
    const controller = new PaymentReconciliationController(
      service as unknown as PaymentReconciliationService,
      {} as PaymentsService,
    );
    const reconciliationId = '10000000-0000-4000-8000-000000000001';
    const actorUserId = '20000000-0000-4000-8000-000000000001';

    await controller.resolveExternalRefund(
      reconciliationId,
      {
        externalRefundReference: 'GW-REFUND-1',
        resolutionNote: 'Refund confirmed externally.',
      },
      {
        userId: actorUserId,
      } as never,
    );

    expect(service.resolveExternalRefund).toHaveBeenCalledWith(
      reconciliationId,
      actorUserId,
      'GW-REFUND-1',
      'Refund confirmed externally.',
    );
  });

  it('passes the authenticated actor and explicit recovery input to PaymentsService', async () => {
    const payments = { recoverReconciledOrder: jest.fn().mockResolvedValue({ dryRun: true }) };
    const controller = new PaymentReconciliationController(
      {} as PaymentReconciliationService,
      payments as unknown as PaymentsService,
    );
    const input = {
      dryRun: true,
      expectedAttemptId: '10000000-0000-4000-8000-000000000001',
      expectedOrderNumber: 'HS-EXPIRED',
      expectedAmountToman: 50000,
    };
    const id = '20000000-0000-4000-8000-000000000001';
    const userId = '30000000-0000-4000-8000-000000000001';
    await controller.recoverOrder(id, input, { userId } as never);
    expect(payments.recoverReconciledOrder).toHaveBeenCalledWith(id, userId, input);
  });
});
