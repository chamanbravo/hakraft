import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { inArray } from 'drizzle-orm';
import { inventory } from '../../src/db/schema/index.ts';
import { InsufficientInventoryError } from '../../src/shared/errors.ts';
import { makeService } from './helpers/make-service.ts';
import { resetInventory, startTestEnv, type TestEnv } from './helpers/test-db.ts';

describe('insufficient inventory is all-or-nothing across tiers', () => {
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
      { name: 'VIP', priceCents: 10_000, quantity: 2 },
      { name: 'FRONT_ROW', priceCents: 5_000, quantity: 0 },
      { name: 'GA', priceCents: 1_000, quantity: 10 },
    ]);
  });

  it('a multi-tier booking fails atomically when any tier is short', async () => {
    const service = makeService(env.handle);

    await expect(
      service.createBooking({
        userId: 'user_x',
        idempotencyKey: randomUUID(),
        items: [
          { ticketTierId: ids['VIP']!, quantity: 1 },
          { ticketTierId: ids['FRONT_ROW']!, quantity: 1 },
          { ticketTierId: ids['GA']!, quantity: 1 },
        ],
      }),
    ).rejects.toBeInstanceOf(InsufficientInventoryError);

    const rows = await env.handle.db
      .select({ id: inventory.ticketTierId, q: inventory.availableQuantity })
      .from(inventory)
      .where(inArray(inventory.ticketTierId, [ids['VIP']!, ids['FRONT_ROW']!, ids['GA']!]));

    const byId = Object.fromEntries(rows.map((r) => [r.id, r.q]));
    expect(byId[ids['VIP']!]).toBe(2);
    expect(byId[ids['FRONT_ROW']!]).toBe(0);
    expect(byId[ids['GA']!]).toBe(10);
  });
});
