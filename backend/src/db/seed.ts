import { sql } from 'drizzle-orm';
import { loadEnv } from '../config/env.ts';
import { createLogger } from '../shared/logger.ts';
import { createDbHandle } from './index.ts';
import { inventory, ticketTiers } from './schema/index.ts';

interface TierSeed {
  name: string;
  priceCents: number;
  totalQuantity: number;
}

const TIER_SEEDS: readonly TierSeed[] = [
  { name: 'VIP', priceCents: 10_000, totalQuantity: 50 },
  { name: 'FRONT_ROW', priceCents: 5_000, totalQuantity: 200 },
  { name: 'GA', priceCents: 1_000, totalQuantity: 1_000 },
];

async function main(): Promise<void> {
  const env = loadEnv();
  const logger = createLogger(env.LOG_LEVEL);
  const handle = createDbHandle(env.DATABASE_URL);

  try {
    for (const seed of TIER_SEEDS) {
      const [tier] = await handle.db
        .insert(ticketTiers)
        .values(seed)
        .onConflictDoUpdate({
          target: ticketTiers.name,
          set: {
            priceCents: seed.priceCents,
            totalQuantity: seed.totalQuantity,
            updatedAt: sql`now()`,
          },
        })
        .returning();
      if (!tier) throw new Error(`Failed to upsert tier ${seed.name}`);

      await handle.db
        .insert(inventory)
        .values({ ticketTierId: tier.id, availableQuantity: seed.totalQuantity })
        .onConflictDoUpdate({
          target: inventory.ticketTierId,
          set: { availableQuantity: seed.totalQuantity, updatedAt: sql`now()` },
        });

      logger.info({ tier: seed.name, id: tier.id }, 'seeded');
    }
    logger.info('seed complete');
  } finally {
    await handle.close();
  }
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
