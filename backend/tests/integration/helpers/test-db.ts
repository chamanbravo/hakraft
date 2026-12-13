import { readdir, readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { sql as drizzleSql } from 'drizzle-orm';
import postgres from 'postgres';
import { createDbHandle, type DbHandle } from '../../../src/db/index.ts';
import { inventory, ticketTiers } from '../../../src/db/schema/index.ts';

export interface TestEnv {
  container: StartedPostgreSqlContainer;
  handle: DbHandle;
  stop: () => Promise<void>;
}

const MIGRATIONS_DIR = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
  '..',
  'src',
  'db',
  'migrations',
);

export async function startTestEnv(): Promise<TestEnv> {
  const container = await new PostgreSqlContainer('postgres:16-alpine')
    .withDatabase('booking')
    .withUsername('booking')
    .withPassword('booking')
    .start();

  const url = `postgres://${container.getUsername()}:${container.getPassword()}@${container.getHost()}:${container.getMappedPort(5432)}/${container.getDatabase()}`;

  const migrator = postgres(url, { max: 1, prepare: false });
  const files = (await readdir(MIGRATIONS_DIR)).filter((n) => n.endsWith('.sql')).sort();
  for (const name of files) {
    const text = await readFile(join(MIGRATIONS_DIR, name), 'utf8');
    await migrator.unsafe(text);
  }
  await migrator.end({ timeout: 5 });

  const handle = createDbHandle(url);
  return {
    container,
    handle,
    stop: async () => {
      await handle.close();
      await container.stop();
    },
  };
}

export async function resetInventory(
  handle: DbHandle,
  tierConfig: { name: string; priceCents: number; quantity: number }[],
): Promise<Record<string, number>> {
  await handle.db.execute(
    drizzleSql`TRUNCATE TABLE "payment_attempts", "booking_items", "bookings" CASCADE`,
  );

  const idsByName: Record<string, number> = {};
  for (const cfg of tierConfig) {
    const [tier] = await handle.db
      .insert(ticketTiers)
      .values({ name: cfg.name, priceCents: cfg.priceCents, totalQuantity: cfg.quantity })
      .onConflictDoUpdate({
        target: ticketTiers.name,
        set: { priceCents: cfg.priceCents, totalQuantity: cfg.quantity },
      })
      .returning();
    if (!tier) throw new Error(`tier upsert failed for ${cfg.name}`);
    idsByName[cfg.name] = tier.id;

    await handle.db
      .insert(inventory)
      .values({ ticketTierId: tier.id, availableQuantity: cfg.quantity })
      .onConflictDoUpdate({
        target: inventory.ticketTierId,
        set: { availableQuantity: cfg.quantity },
      });
  }
  return idsByName;
}
