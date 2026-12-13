import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { bookings, inventory } from '../../src/db/schema/index.ts';
import {
  InsufficientInventoryError,
  PaymentDeclinedError,
} from '../../src/shared/errors.ts';
import { makeService } from './helpers/make-service.ts';
import { resetInventory, startTestEnv, type TestEnv } from './helpers/test-db.ts';

describe('concurrent single-tier booking — overbooking is impossible', () => {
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
      { name: 'VIP', priceCents: 10_000, quantity: 1 },
      { name: 'FRONT_ROW', priceCents: 5_000, quantity: 10 },
      { name: 'GA', priceCents: 1_000, quantity: 50 },
    ]);
    vipTierId = ids['VIP']!;
  });

  it('exactly one of 20 concurrent requests wins when VIP=1', async () => {
    const service = makeService(env.handle);

    const results = await Promise.allSettled(
      Array.from({ length: 20 }, (_, i) =>
        service.createBooking({
          userId: `user_${i}`,
          idempotencyKey: randomUUID(),
          items: [{ ticketTierId: vipTierId, quantity: 1 }],
          payment: { outcome: 'success' },
        }),
      ),
    );

    const successes = results.filter((r) => r.status === 'fulfilled');
    const failures = results.filter((r) => r.status === 'rejected');

    expect(successes).toHaveLength(1);
    expect(failures).toHaveLength(19);
    for (const f of failures) {
      if (f.status !== 'rejected') continue;
      expect(f.reason).toBeInstanceOf(InsufficientInventoryError);
    }

    const [invRow] = await env.handle.db
      .select({ q: inventory.availableQuantity })
      .from(inventory)
      .where(eq(inventory.ticketTierId, vipTierId));
    expect(invRow?.q).toBe(0);

    const confirmed = await env.handle.db
      .select({ id: bookings.id })
      .from(bookings)
      .where(eq(bookings.status, 'CONFIRMED'));
    expect(confirmed).toHaveLength(1);
  }, 60_000);

  it('a payment failure restores inventory exactly once', async () => {
    const service = makeService(env.handle);

    await expect(
      service.createBooking({
        userId: 'user_pay_fail',
        idempotencyKey: randomUUID(),
        items: [{ ticketTierId: vipTierId, quantity: 1 }],
        payment: { outcome: 'failure' },
      }),
    ).rejects.toBeInstanceOf(PaymentDeclinedError);

    const [invRow] = await env.handle.db
      .select({ q: inventory.availableQuantity })
      .from(inventory)
      .where(eq(inventory.ticketTierId, vipTierId));
    expect(invRow?.q).toBe(1);
  });
});
