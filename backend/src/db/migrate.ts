import { readdir, readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import postgres from 'postgres';
import { loadEnv } from '../config/env.ts';
import { createLogger } from '../shared/logger.ts';

// Thin SQL migration runner: walks migrations/*.sql in filename order,
// records applied names in a journal table, skips what has already run.
async function main(): Promise<void> {
  const env = loadEnv();
  const logger = createLogger(env.LOG_LEVEL);
  const sql = postgres(env.DATABASE_URL, { max: 1, prepare: false });

  try {
    await sql`
      CREATE TABLE IF NOT EXISTS "_migrations" (
        "name" text PRIMARY KEY,
        "applied_at" timestamptz NOT NULL DEFAULT now()
      )
    `;

    const migrationsDir = join(dirname(fileURLToPath(import.meta.url)), 'migrations');
    const files = (await readdir(migrationsDir)).filter((n) => n.endsWith('.sql')).sort();

    const applied = new Set(
      (await sql<{ name: string }[]>`SELECT name FROM "_migrations"`).map((row) => row.name),
    );

    for (const name of files) {
      if (applied.has(name)) {
        logger.info({ migration: name }, 'already applied');
        continue;
      }
      const text = await readFile(join(migrationsDir, name), 'utf8');
      logger.info({ migration: name }, 'applying');
      await sql.begin(async (tx) => {
        await tx.unsafe(text);
        await tx`INSERT INTO "_migrations" ("name") VALUES (${name})`;
      });
      logger.info({ migration: name }, 'applied');
    }
    logger.info('migrations complete');
  } finally {
    await sql.end({ timeout: 5 });
  }
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
