import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { bookings, inventory } from '../../src/db/schema/index.ts';
import { IdempotencyConflictError } from '../../src/shared/errors.ts';
import { makeService } from './helpers/make-service.ts';
import { resetInventory, startTestEnv, type TestEnv } from './helpers/test-db.ts';

describe('idempotency contract', () => {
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

  it('identical replay returns the same booking and does not decrement inventory twice', async () => {
    const service = makeService(env.handle);
    const key = randomUUID();
    const payload = {
      userId: 'user_1',
      idempotencyKey: key,
      items: [{ ticketTierId: vipTierId, quantity: 2 }],
      payment: { outcome: 'success' as const },
    };

    const first = await service.createBooking(payload);
    const second = await service.createBooking(payload);

    expect(second.isReplay).toBe(true);
    expect(second.booking.id).toBe(first.booking.id);

    const [inv] = await env.handle.db
      .select({ q: inventory.availableQuantity })
      .from(inventory)
      .where(eq(inventory.ticketTierId, vipTierId));
    expect(inv?.q).toBe(3);

    const rows = await env.handle.db
      .select({ id: bookings.id })
      .from(bookings)
      .where(eq(bookings.userId, 'user_1'));
    expect(rows).toHaveLength(1);
  });

  it('same key with a different payload returns IDEMPOTENCY_CONFLICT', async () => {
    const service = makeService(env.handle);
    const key = randomUUID();

    await service.createBooking({
      userId: 'user_2',
      idempotencyKey: key,
      items: [{ ticketTierId: vipTierId, quantity: 1 }],
    });

    await expect(
      service.createBooking({
        userId: 'user_2',
        idempotencyKey: key,
        items: [{ ticketTierId: vipTierId, quantity: 3 }],
      }),
    ).rejects.toBeInstanceOf(IdempotencyConflictError);
  });

  it('two concurrent identical requests collapse to one booking', async () => {
    const service = makeService(env.handle);
    const key = randomUUID();
    const payload = {
      userId: 'user_3',
      idempotencyKey: key,
      items: [{ ticketTierId: vipTierId, quantity: 1 }],
      payment: { outcome: 'success' as const },
    };

    const [a, b] = await Promise.all([
      service.createBooking(payload),
      service.createBooking(payload),
    ]);
    expect(a.booking.id).toBe(b.booking.id);

    const [inv] = await env.handle.db
      .select({ q: inventory.availableQuantity })
      .from(inventory)
      .where(eq(inventory.ticketTierId, vipTierId));
    expect(inv?.q).toBe(4);
  });
});
