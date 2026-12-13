import type { Server } from 'node:http';
import { createApp } from './app.ts';
import { loadEnv } from './config/env.ts';
import { createLogger } from './shared/logger.ts';

function main(): void {
  const env = loadEnv();
  const logger = createLogger(env.LOG_LEVEL);

  const app = createApp({
    env,
    logger,
    isDbReady: async () => true,
  });

  const server: Server = app.listen(env.PORT, () => {
    logger.info({ port: env.PORT }, 'listening');
  });

  const shutdown = (signal: string): void => {
    logger.info({ signal }, 'shutting down');
    server.close((err) => {
      if (err) logger.error({ err }, 'server close failed');
      process.exit(0);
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
