import { sql } from 'drizzle-orm';
import { check, integer, pgTable, serial, timestamp } from 'drizzle-orm/pg-core';
import { ticketTiers } from './ticket-tiers.ts';

// The CHECK makes negative values impossible at the database level; the
// reservation path relies on this as its last line of defence.
export const inventory = pgTable(
  'inventory',
  {
    id: serial('id').primaryKey(),
    ticketTierId: integer('ticket_tier_id')
      .notNull()
      .unique()
      .references(() => ticketTiers.id, { onDelete: 'restrict' }),
    availableQuantity: integer('available_quantity').notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    availableNonNegative: check(
      'inventory_available_non_negative',
      sql`${t.availableQuantity} >= 0`,
    ),
  }),
);

export type Inventory = typeof inventory.$inferSelect;
export type NewInventory = typeof inventory.$inferInsert;
