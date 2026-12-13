import { sql } from 'drizzle-orm';
import { check, integer, pgTable, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { bookings } from './bookings.ts';
import { ticketTiers } from './ticket-tiers.ts';

export const bookingItems = pgTable(
  'booking_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    bookingId: uuid('booking_id')
      .notNull()
      .references(() => bookings.id, { onDelete: 'cascade' }),
    ticketTierId: integer('ticket_tier_id')
      .notNull()
      .references(() => ticketTiers.id, { onDelete: 'restrict' }),
    quantity: integer('quantity').notNull(),
    unitPriceCents: integer('unit_price_cents').notNull(),
    subtotalCents: integer('subtotal_cents').notNull(),
  },
  (t) => ({
    bookingTierUnique: uniqueIndex('booking_items_booking_tier_uq').on(t.bookingId, t.ticketTierId),
    quantityPositive: check('booking_items_quantity_positive', sql`${t.quantity} > 0`),
    unitPricePositive: check('booking_items_unit_price_positive', sql`${t.unitPriceCents} > 0`),
    subtotalPositive: check('booking_items_subtotal_positive', sql`${t.subtotalCents} > 0`),
  }),
);

export type BookingItem = typeof bookingItems.$inferSelect;
export type NewBookingItem = typeof bookingItems.$inferInsert;
