import type { DbHandle } from '../../../src/db/index.ts';
import { BookingService } from '../../../src/modules/bookings/booking.service.ts';
import {
  SimulatedPaymentAdapter,
  type PaymentOutcomeRequest,
} from '../../../src/modules/payments/payment.adapter.ts';
import { createLogger } from '../../../src/shared/logger.ts';

export function makeService(
  handle: DbHandle,
  overrides: Partial<{
    defaultOutcome: PaymentOutcomeRequest;
    latencyMs: number;
    ttlSeconds: number;
  }> = {},
): BookingService {
  const logger = createLogger('fatal');
  const payments = new SimulatedPaymentAdapter({
    defaultOutcome: overrides.defaultOutcome ?? 'success',
    latencyMs: overrides.latencyMs ?? 0,
  });
  return new BookingService({
    db: handle.db,
    payments,
    logger,
    reservationTtlSeconds: overrides.ttlSeconds ?? 600,
  });
}
