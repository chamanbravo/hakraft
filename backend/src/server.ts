import type { Server } from 'node:http';
import { createApp } from './app.ts';
import { loadEnv } from './config/env.ts';
import { createDbHandle } from './db/index.ts';
import { createLogger } from './shared/logger.ts';

function main(): void {
  const env = loadEnv();
  const logger = createLogger(env.LOG_LEVEL);
  const handle = createDbHandle(env.DATABASE_URL);

  const app = createApp({
    env,
    db: handle.db,
    logger,
    isDbReady: async () => {
      try {
        await handle.sql`SELECT 1`;
        return true;
      } catch {
        return false;
      }
    },
  });

  const server: Server = app.listen(env.PORT, () => {
    logger.info({ port: env.PORT }, 'listening');
  });

  const shutdown = (signal: string): void => {
    logger.info({ signal }, 'shutting down');
    server.close((err) => {
      if (err) logger.error({ err }, 'server close failed');
      handle
        .close()
        .then(() => process.exit(0))
        .catch((closeErr: unknown) => {
          logger.error({ err: closeErr }, 'db close failed');
          process.exit(1);
        });
    });
    setTimeout(() => {
      logger.error('forced exit after 10s');
      process.exit(1);
    }, 10_000).unref();
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

try {
  main();
} catch (err) {
  console.error(err);
  process.exit(1);
}
