import { asc, eq } from 'drizzle-orm';
import { Router, type Router as ExpressRouter } from 'express';
import type { AppDatabase } from '../../db/index.ts';
import { inventory, ticketTiers } from '../../db/schema/index.ts';
import { sendData } from '../../shared/http.ts';

export function createTicketRouter(db: AppDatabase): ExpressRouter {
  const router = Router();

  router.get('/tickets', async (_req, res, next) => {
    try {
      const tiers = await db
        .select({
          id: ticketTiers.id,
          name: ticketTiers.name,
          priceCents: ticketTiers.priceCents,
        })
        .from(ticketTiers)
        .orderBy(asc(ticketTiers.id));
      sendData(res, 200, tiers);
    } catch (err) {
      next(err);
    }
  });

  router.get('/tickets/availability', async (_req, res, next) => {
    try {
      const rows = await db
        .select({
          ticketTierId: ticketTiers.id,
          name: ticketTiers.name,
          priceCents: ticketTiers.priceCents,
          availableQuantity: inventory.availableQuantity,
        })
        .from(ticketTiers)
        .innerJoin(inventory, eq(inventory.ticketTierId, ticketTiers.id))
        .orderBy(asc(ticketTiers.id));
      sendData(res, 200, rows);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
