import { BadGatewayException, ServiceUnavailableException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { PaymentInitiationUnknownError } from '../payment-initiation-unknown.error';
import { IranDargahPaymentGateway } from './irandargah-payment.gateway';

describe('IranDargahPaymentGateway', () => {
  const fetchSpy = jest.spyOn(globalThis, 'fetch');

  afterEach(() => {
    jest.clearAllMocks();
  });

  afterAll(() => {
    fetchSpy.mockRestore();
  });

  function createGateway(sandbox = true, token = `idg_test_${'a'.repeat(32)}`) {
    const config = {
      get: jest.fn((key: string, fallback: unknown) => {
        const values: Record<string, unknown> = {
          IRANDARGAH_API_TOKEN: token,
          IRANDARGAH_SANDBOX: sandbox,
          IRANDARGAH_REQUEST_TIMEOUT_MS: 8_000,
        };
        return values[key] ?? fallback;
      }),
    };

    return new IranDargahPaymentGateway(config as unknown as ConfigService);
  }

  it('creates a sandbox payment with a GET callback and trusted redirect', async () => {
    fetchSpy.mockResolvedValue(
      Response.json({
        success: true,
        data: {
          transaction: {
            authority: '2025100121424146HC',
            gateway_url: 'https://sandbox.irandargah.com/startpay/2025100121424146HC',
          },
        },
      }),
    );
    const gateway = createGateway();

    await expect(
      gateway.initiate({
        attemptId: '10000000-0000-4000-8000-000000000001',
        orderNumber: 'HS-TEST',
        amountRial: '100000',
        callbackUrl:
          'https://hamidian.shop/api/payment/callback/10000000-0000-4000-8000-000000000001',
      }),
    ).resolves.toEqual({
      authority: '2025100121424146HC',
      paymentUrl: 'https://sandbox.irandargah.com/startpay/2025100121424146HC',
    });

    expect(fetchSpy).toHaveBeenCalledWith(
      'https://sandbox.irandargah.com/v2/payments',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({
          Authorization: expect.stringMatching(/^Bearer idg_test_/),
          'Idempotency-Key': 'payment-10000000-0000-4000-8000-000000000001',
        }),
        body: JSON.stringify({
          amount: 100_000,
          order_id: 'HS-TEST-EAAAAAAAQACAAAAAAAAAAQ',
          callback_url:
            'https://hamidian.shop/api/payment/callback/10000000-0000-4000-8000-000000000001',
          description: 'Hamidian Silver order HS-TEST',
          action: 'GET',
          direct_verify: false,
        }),
      }),
    );
  });

  it('uses a distinct merchant order ID for each attempt on the same store order', async () => {
    fetchSpy.mockImplementation(async () =>
      Response.json({
        success: true,
        data: {
          transaction: {
            authority: 'AUTH',
            gateway_url: 'https://sandbox.irandargah.com/startpay/AUTH',
          },
        },
      }),
    );
    const gateway = createGateway();
    const orderNumber = 'HS-0123456789ABCDEF';
    for (const suffix of ['1', '2']) {
      await gateway.initiate({
        attemptId: `10000000-0000-4000-8000-00000000000${suffix}`,
        orderNumber,
        amountRial: '100000',
        callbackUrl: 'https://hamidian.shop/payment/callback/',
      });
    }

    const merchantIds = fetchSpy.mock.calls.map(
      ([, request]) => (JSON.parse(String(request?.body)) as { order_id: string }).order_id,
    );
    expect(merchantIds[0]).toMatch(/^HS-0123456789ABCDEF-[A-Za-z0-9_-]{22}$/);
    expect(merchantIds[1]).toMatch(/^HS-0123456789ABCDEF-[A-Za-z0-9_-]{22}$/);
    expect(merchantIds[0]).not.toBe(merchantIds[1]);
  });

  it('verifies the authority and exact Rial amount', async () => {
    fetchSpy.mockResolvedValue(
      Response.json({
        success: true,
        status_code: 200,
        data: {
          verification: {
            ref_id: '123456789',
            authority: '2025100121424146HC',
            amount: 250000,
          },
        },
      }),
    );
    const gateway = createGateway();

    await expect(
      gateway.verify({ authority: '2025100121424146HC', amountRial: '250000' }),
    ).resolves.toEqual({ success: true, referenceId: '123456789' });
  });

  it('reads an existing verified payment without issuing a verification request', async () => {
    fetchSpy.mockResolvedValue(
      Response.json({
        success: true,
        status_code: 200,
        data: { verification: { ref_id: 'REF-1', authority: 'AUTH', amount: 250000 } },
      }),
    );
    const gateway = createGateway(false, `idg_live_${'a'.repeat(32)}`);
    await expect(
      gateway.readVerification({ authority: 'AUTH', amountRial: '250000' }),
    ).resolves.toEqual({ success: true, referenceId: 'REF-1' });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(fetchSpy).toHaveBeenCalledWith(
      'https://ipg.irandargah.com/v2/verifications/AUTH',
      expect.objectContaining({ method: 'GET', body: undefined }),
    );
  });

  it.each([
    { status_code: 201, authority: 'AUTH' },
    { status_code: 200, authority: undefined },
    { status_code: 200, authority: 'DIFFERENT-AUTH' },
  ])('does not confirm inconsistent verification evidence %p', async (verification) => {
    fetchSpy.mockResolvedValue(
      Response.json({
        success: true,
        status_code: verification.status_code,
        data: {
          verification: { ref_id: 'REF', authority: verification.authority, amount: 250000 },
        },
      }),
    );

    await expect(
      createGateway().verify({ authority: 'AUTH', amountRial: '250000' }),
    ).resolves.toMatchObject({
      success: false,
    });
  });

  it.each([
    [100, 'pending', undefined],
    [400, 'failed', true],
    [408, 'timeout', true],
    [409, 'cancelled', true],
  ])(
    'classifies a verification rejection using payment status %i',
    async (code, status, definitive) => {
      fetchSpy
        .mockResolvedValueOnce(Response.json({ success: false, status_code: -33 }, { status: 400 }))
        .mockResolvedValueOnce(
          Response.json({
            success: false,
            status_code: code,
            data: { transaction: { status, authority: 'AUTH', amount: 250000 } },
          }),
        );

      const result = await createGateway().verify({ authority: 'AUTH', amountRial: '250000' });
      expect(result.success).toBe(false);
      if (!result.success) expect(result.definitiveFailure).toBe(definitive);
      expect(fetchSpy).toHaveBeenLastCalledWith(
        'https://sandbox.irandargah.com/v2/payments/AUTH',
        expect.objectContaining({ method: 'GET', redirect: 'error' }),
      );
    },
  );

  it('maps a verification business rejection to a failed result', async () => {
    fetchSpy.mockResolvedValue(
      Response.json(
        {
          success: false,
          error: { code: -19, message: 'شناسه یا مبلغ اشتباه است' },
        },
        { status: 400 },
      ),
    );
    const gateway = createGateway();

    await expect(
      gateway.verify({ authority: '2025100121424146HC', amountRial: '250000' }),
    ).resolves.toEqual({
      success: false,
      code: '-19',
      message: 'شناسه یا مبلغ اشتباه است',
    });
  });

  it('rejects unsafe amounts and mismatched environment tokens before calling the API', async () => {
    await expect(
      createGateway().initiate({
        attemptId: '10000000-0000-4000-8000-000000000001',
        orderNumber: 'HS-TEST',
        amountRial: '99999',
        callbackUrl: 'https://hamidian.shop/callback',
      }),
    ).rejects.toBeInstanceOf(BadGatewayException);

    await expect(
      createGateway(false).verify({ authority: 'AUTH', amountRial: '100000' }),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('marks initiation as unknown when the request transport fails', async () => {
    fetchSpy.mockRejectedValue(new Error('network unavailable'));

    await expect(
      createGateway().initiate({
        attemptId: '10000000-0000-4000-8000-000000000001',
        orderNumber: 'HS-TEST',
        amountRial: '100000',
        callbackUrl: 'https://hamidian.shop/callback',
      }),
    ).rejects.toBeInstanceOf(PaymentInitiationUnknownError);
  });
});
