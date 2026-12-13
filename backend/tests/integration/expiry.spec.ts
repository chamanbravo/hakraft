import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import { bookings, inventory } from '../../src/db/schema/index.ts';
import { makeService } from './helpers/make-service.ts';
import { resetInventory, startTestEnv, type TestEnv } from './helpers/test-db.ts';

describe('expiry sweeper', () => {
  let env: TestEnv;
  let vipTierId: number;

  beforeAll(async () => {
    env = await startTestEnv();
  }, 120_000);

  afterAll(async () => {
    if (env) await env.stop();
  });

  beforeEach(async () => {
    const ids = await resetInventory(env.handle, [
      { name: 'VIP', priceCents: 10_000, quantity: 5 },
      { name: 'FRONT_ROW', priceCents: 5_000, quantity: 10 },
      { name: 'GA', priceCents: 1_000, quantity: 50 },
    ]);
    vipTierId = ids['VIP']!;
  });

  it('transitions expired PENDING bookings to EXPIRED and restores inventory', async () => {
    const service = makeService(env.handle, { ttlSeconds: 600 });
    const { booking } = await service.createBooking({
      userId: 'user_exp',
      idempotencyKey: randomUUID(),
      items: [{ ticketTierId: vipTierId, quantity: 2 }],
      payment: { outcome: 'success' },
    });

    // Reset back to PENDING with a past expiry to simulate an abandoned reservation.
    await env.handle.db
      .update(bookings)
      .set({ status: 'PENDING', expiresAt: sql`now() - interval '1 hour'` })
      .where(eq(bookings.id, booking.id));

    await env.handle.db
      .update(inventory)
      .set({ availableQuantity: 3 })
      .where(eq(inventory.ticketTierId, vipTierId));

    const first = await service.sweepExpired();
    expect(first.swept).toBe(1);

    const [after] = await env.handle.db
      .select({ q: inventory.availableQuantity })
      .from(inventory)
      .where(eq(inventory.ticketTierId, vipTierId));
    expect(after?.q).toBe(5);

    const second = await service.sweepExpired();
    expect(second.swept).toBe(0);

    const [row] = await env.handle.db
      .select({ status: bookings.status })
      .from(bookings)
      .where(eq(bookings.id, booking.id));
    expect(row?.status).toBe('EXPIRED');
  });
});
