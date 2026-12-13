import express, { type Express, type Request } from 'express';
import { pinoHttp } from 'pino-http';
import type { AppEnv } from './config/env.ts';
import type { AppDatabase } from './db/index.ts';
import { createErrorHandler } from './middleware/error-handler.ts';
import { requestIdMiddleware } from './middleware/request-id.ts';
import { createTicketRouter } from './modules/tickets/ticket.controller.ts';
import { sendData } from './shared/http.ts';
import type { Logger } from './shared/logger.ts';

export interface AppDeps {
  env: AppEnv;
  db: AppDatabase;
  logger: Logger;
  isDbReady: () => Promise<boolean>;
}

export function createApp(deps: AppDeps): Express {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '32kb' }));
  app.use(requestIdMiddleware);
  app.use(
    pinoHttp({
      logger: deps.logger,
      customProps: (req) => ({ requestId: (req as Request & { id?: string }).id }),
    }),
  );

  app.get('/api/health', (_req, res) => sendData(res, 200, { status: 'ok' }));

  app.get('/api/health/ready', async (_req, res) => {
    const ready = await deps.isDbReady();
    if (ready) {
      sendData(res, 200, { status: 'ready' });
      return;
    }
    res.status(503).json({ error: { code: 'NOT_READY', message: 'Database unavailable.' } });
  });

  app.use('/api', createTicketRouter(deps.db));

  app.use((_req, res) => {
    res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Route not found.' } });
  });

  app.use(createErrorHandler(deps.logger));
  return app;
}
