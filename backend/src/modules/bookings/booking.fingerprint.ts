import { createHash } from 'node:crypto';
import type { CreateBookingRequest } from './booking.types.ts';

// Stable hash of the user-visible payload, order-independent over items,
// so a reordered retry is still "the same" request.
export function computeRequestFingerprint(input: CreateBookingRequest): string {
  const canonical = {
    userId: input.userId,
    items: [...input.items]
      .map((i) => ({ ticketTierId: i.ticketTierId, quantity: i.quantity }))
      .sort((a, b) => a.ticketTierId - b.ticketTierId),
  };
  return createHash('sha256').update(JSON.stringify(canonical)).digest('hex');
}
