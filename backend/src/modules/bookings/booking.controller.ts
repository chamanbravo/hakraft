import { Router, type Router as ExpressRouter } from 'express';
import { ValidationError } from '../../shared/errors.ts';
import { sendData } from '../../shared/http.ts';
import type { BookingService } from './booking.service.ts';
import { createBookingSchema } from './booking.schema.ts';
import type { CreateBookingRequest } from './booking.types.ts';

export function createBookingRouter(service: BookingService): ExpressRouter {
  const router = Router();

  router.post('/bookings', async (req, res, next) => {
    const parsed = createBookingSchema.safeParse(req.body);
    if (!parsed.success) {
      return next(new ValidationError({ issues: parsed.error.flatten() }));
    }
    const { userId, idempotencyKey, items, payment } = parsed.data;
    const request: CreateBookingRequest = {
      userId,
      idempotencyKey,
      items,
      ...(payment?.outcome !== undefined && { payment: { outcome: payment.outcome } }),
    };
    try {
      const outcome = await service.createBooking(request);
      sendData(res, outcome.isReplay ? 200 : 201, outcome.booking);
    } catch (err) {
      next(err);
    }
  });

  router.get('/bookings/:id', async (req, res, next) => {
    try {
      const view = await service.getBooking(req.params.id);
      sendData(res, 200, view);
    } catch (err) {
      next(err);
    }
  });

  router.get('/bookings/:id/status', async (req, res, next) => {
    try {
      const status = await service.getBookingStatus(req.params.id);
      sendData(res, 200, status);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
