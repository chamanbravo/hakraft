import { describe, expect, it } from 'vitest';
import { computeRequestFingerprint } from '../../src/modules/bookings/booking.fingerprint.ts';

describe('computeRequestFingerprint', () => {
  it('is stable regardless of item order', () => {
    const a = computeRequestFingerprint({
      userId: 'u',
      idempotencyKey: 'k',
      items: [
        { ticketTierId: 2, quantity: 3 },
        { ticketTierId: 1, quantity: 1 },
      ],
    });
    const b = computeRequestFingerprint({
      userId: 'u',
      idempotencyKey: 'k',
      items: [
        { ticketTierId: 1, quantity: 1 },
        { ticketTierId: 2, quantity: 3 },
      ],
    });
    expect(a).toBe(b);
  });

  it('changes when quantities change', () => {
    const base = computeRequestFingerprint({
      userId: 'u',
      idempotencyKey: 'k',
      items: [{ ticketTierId: 1, quantity: 1 }],
    });
    const mutated = computeRequestFingerprint({
      userId: 'u',
      idempotencyKey: 'k',
      items: [{ ticketTierId: 1, quantity: 2 }],
    });
    expect(base).not.toBe(mutated);
  });

  it('changes when user changes', () => {
    const a = computeRequestFingerprint({
      userId: 'a',
      idempotencyKey: 'k',
      items: [{ ticketTierId: 1, quantity: 1 }],
    });
    const b = computeRequestFingerprint({
      userId: 'b',
      idempotencyKey: 'k',
      items: [{ ticketTierId: 1, quantity: 1 }],
    });
    expect(a).not.toBe(b);
  });
});
