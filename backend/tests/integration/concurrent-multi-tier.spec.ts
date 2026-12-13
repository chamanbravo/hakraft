import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { eq, inArray, sum } from 'drizzle-orm';
import { bookingItems, bookings, inventory } from '../../src/db/schema/index.ts';
import { makeService } from './helpers/make-service.ts';
import { resetInventory, startTestEnv, type TestEnv } from './helpers/test-db.ts';

describe('concurrent multi-tier bookings — no deadlock, no overbooking', () => {
  let env: TestEnv;
  let ids: Record<string, number>;

  beforeAll(async () => {
    env = await startTestEnv();
  }, 120_000);

  afterAll(async () => {
    if (env) await env.stop();
  });

  beforeEach(async () => {
    ids = await resetInventory(env.handle, [
      { name: 'VIP', priceCents: 10_000, quantity: 10 },
      { name: 'FRONT_ROW', priceCents: 5_000, quantity: 10 },
      { name: 'GA', priceCents: 1_000, quantity: 10 },
    ]);
  });

  it('30 overlapping multi-tier requests never overbook and all complete', async () => {
    const service = makeService(env.handle);

    // Half the requests present items in VIP,FRONT_ROW order; half present
    // them reversed. A naive lock would deadlock; ascending-id locking won't.
    const requests = Array.from({ length: 30 }, (_, i) => {
      const reverse = i % 2 === 0;
      const items = reverse
        ? [
            { ticketTierId: ids['FRONT_ROW']!, quantity: 1 },
            { ticketTierId: ids['VIP']!, quantity: 1 },
          ]
        : [
            { ticketTierId: ids['VIP']!, quantity: 1 },
            { ticketTierId: ids['FRONT_ROW']!, quantity: 1 },
          ];
      return service.createBooking({
        userId: `user_${i}`,
        idempotencyKey: randomUUID(),
        items,
        payment: { outcome: 'success' },
      });
    });

    const results = await Promise.allSettled(requests);
    const successes = results.filter((r) => r.status === 'fulfilled').length;
    const failures = results.filter((r) => r.status === 'rejected').length;

    expect(successes).toBe(10);
    expect(failures).toBe(20);

    const invRows = await env.handle.db
      .select({ tier: inventory.ticketTierId, q: inventory.availableQuantity })
      .from(inventory)
      .where(inArray(inventory.ticketTierId, [ids['VIP']!, ids['FRONT_ROW']!]));
    for (const row of invRows) {
      expect(row.q).toBe(0);
    }

    const [sumRow] = await env.handle.db
      .select({ total: sum(bookingItems.quantity) })
      .from(bookingItems)
      .innerJoin(bookings, eq(bookings.id, bookingItems.bookingId))
      .where(eq(bookings.status, 'CONFIRMED'));
    expect(Number(sumRow?.total ?? 0)).toBe(20);
  }, 90_000);
});
