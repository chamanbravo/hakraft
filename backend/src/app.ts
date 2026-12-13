import express, { type Express, type Request, type Response } from 'express';
import rateLimit from 'express-rate-limit';
import { pinoHttp } from 'pino-http';
import type { AppEnv } from './config/env.ts';
import type { AppDatabase } from './db/index.ts';
import { createErrorHandler } from './middleware/error-handler.ts';
import { requestIdMiddleware } from './middleware/request-id.ts';
import { createBookingRouter } from './modules/bookings/booking.controller.ts';
import { BookingService } from './modules/bookings/booking.service.ts';
import { SimulatedPaymentAdapter } from './modules/payments/payment.adapter.ts';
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

  const payments = new SimulatedPaymentAdapter({
    defaultOutcome: deps.env.PAYMENT_DEFAULT_OUTCOME,
    latencyMs: deps.env.PAYMENT_LATENCY_MS,
  });
  const bookingService = new BookingService({
    db: deps.db,
    payments,
    logger: deps.logger,
    reservationTtlSeconds: deps.env.RESERVATION_TTL_SECONDS,
  });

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

  const bookingsLimiter = rateLimit({
    windowMs: 60_000,
    max: deps.env.RATE_LIMIT_BOOKINGS_PER_MIN,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    handler: (_req: Request, res: Response) => {
      res.status(429).json({
        error: { code: 'RATE_LIMITED', message: 'Too many booking requests.' },
      });
    },
  });
  app.use('/api/bookings', bookingsLimiter);
  app.use('/api', createBookingRouter(bookingService));

  app.use((_req, res) => {
    res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Route not found.' } });
  });

  app.use(createErrorHandler(deps.logger));
  return app;
}
