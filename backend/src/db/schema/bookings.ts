import { sql } from 'drizzle-orm';
import {
  check,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

export const BOOKING_STATUSES = ['PENDING', 'CONFIRMED', 'FAILED', 'EXPIRED'] as const;
export type BookingStatus = (typeof BOOKING_STATUSES)[number];

// UNIQUE (user_id, idempotency_key) collapses concurrent duplicate requests
// to one booking. A paired request fingerprint distinguishes a replay from a
// mutated retry that reuses the same key.
export const bookings = pgTable(
  'bookings',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: text('user_id').notNull(),
    status: text('status').notNull().$type<BookingStatus>(),
    totalCents: integer('total_cents').notNull(),
    currency: text('currency').notNull().default('USD'),
    idempotencyKey: text('idempotency_key').notNull(),
    requestFingerprint: text('request_fingerprint').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    userIdempotencyUnique: uniqueIndex('bookings_user_idempotency_uq').on(
      t.userId,
      t.idempotencyKey,
    ),
    statusExpiresIdx: index('bookings_status_expires_idx').on(t.status, t.expiresAt),
    totalPositive: check('bookings_total_positive', sql`${t.totalCents} > 0`),
    currencyUsd: check('bookings_currency_usd', sql`${t.currency} = 'USD'`),
    statusValid: check(
      'bookings_status_valid',
      sql`${t.status} IN ('PENDING','CONFIRMED','FAILED','EXPIRED')`,
    ),
  }),
);

export type Booking = typeof bookings.$inferSelect;
export type NewBooking = typeof bookings.$inferInsert;
