import { setTimeout as sleep } from 'node:timers/promises';

export type PaymentOutcomeRequest = 'success' | 'failure' | 'random';

export interface PaymentChargeInput {
  bookingId: string;
  amountCents: number;
  requestedOutcome?: PaymentOutcomeRequest;
}

export type PaymentChargeResult =
  | { status: 'SUCCESS' }
  | { status: 'FAILED'; reason: string };

export interface PaymentAdapterOptions {
  defaultOutcome: PaymentOutcomeRequest;
  latencyMs: number;
}

// Stand-in for a real provider. Outcome is driven by the request flag so
// tests can force either path; a real integration would ignore that flag
// and call Stripe/Adyen/etc. with the same interface.
export class SimulatedPaymentAdapter {
  constructor(private readonly opts: PaymentAdapterOptions) {}

  async charge(input: PaymentChargeInput): Promise<PaymentChargeResult> {
    if (this.opts.latencyMs > 0) {
      await sleep(this.opts.latencyMs);
    }
    const outcome = input.requestedOutcome ?? this.opts.defaultOutcome;
    switch (outcome) {
      case 'success':
        return { status: 'SUCCESS' };
      case 'failure':
        return { status: 'FAILED', reason: 'Simulated decline (requested failure).' };
      case 'random':
        return Math.random() < 0.5
          ? { status: 'SUCCESS' }
          : { status: 'FAILED', reason: 'Simulated random decline.' };
    }
  }
}
