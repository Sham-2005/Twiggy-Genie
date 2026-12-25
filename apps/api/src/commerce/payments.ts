import type { PaymentMethodDto, PaymentStatusDto } from '@twiggy/shared';

export interface PaymentIntentInput {
  orderId: string;
  method: PaymentMethodDto;
  amountPaise: number;
  currency: 'INR';
}

export interface PaymentIntentResult {
  provider: string;
  status: PaymentStatusDto;
  externalReference: string | null;
  failureReason: string | null;
}

/**
 * Payment provider abstraction (Phase 4).
 * Real gateway integration is intentionally deferred.
 * Never accepts or stores card numbers, CVVs, or sensitive payment credentials.
 */
export interface PaymentProvider {
  createPaymentIntent(input: PaymentIntentInput): Promise<PaymentIntentResult>;
  refundPayment(externalReference: string | null, amountPaise: number): Promise<PaymentStatusDto>;
}

export class StubPaymentProvider implements PaymentProvider {
  createPaymentIntent(input: PaymentIntentInput): Promise<PaymentIntentResult> {
    if (input.method === 'COD') {
      return Promise.resolve({
        provider: 'cod',
        status: 'PENDING',
        externalReference: null,
        failureReason: null,
      });
    }
    return Promise.resolve({
      provider: 'placeholder-gateway',
      status: 'PENDING',
      externalReference: `pay_sim_${input.orderId.slice(0, 8)}`,
      failureReason: null,
    });
  }

  refundPayment(
    _externalReference: string | null,
    _amountPaise: number,
  ): Promise<PaymentStatusDto> {
    return Promise.resolve('REFUNDED');
  }
}
