CREATE TABLE IF NOT EXISTS "ticket_tiers" (
  "id" serial PRIMARY KEY NOT NULL,
  "name" text NOT NULL,
  "price_cents" integer NOT NULL,
  "total_quantity" integer NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "ticket_tiers_name_unique" UNIQUE ("name"),
  CONSTRAINT "ticket_tiers_price_cents_positive" CHECK ("price_cents" > 0),
  CONSTRAINT "ticket_tiers_total_quantity_non_negative" CHECK ("total_quantity" >= 0)
);

CREATE TABLE IF NOT EXISTS "inventory" (
  "id" serial PRIMARY KEY NOT NULL,
  "ticket_tier_id" integer NOT NULL,
  "available_quantity" integer NOT NULL,
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "inventory_ticket_tier_id_unique" UNIQUE ("ticket_tier_id"),
  CONSTRAINT "inventory_ticket_tier_id_fk" FOREIGN KEY ("ticket_tier_id")
    REFERENCES "ticket_tiers"("id") ON DELETE RESTRICT,
  CONSTRAINT "inventory_available_non_negative" CHECK ("available_quantity" >= 0)
);

CREATE TABLE IF NOT EXISTS "bookings" (
  "id" uuid PRIMARY KEY NOT NULL DEFAULT gen_random_uuid(),
  "user_id" text NOT NULL,
  "status" text NOT NULL,
  "total_cents" integer NOT NULL,
  "currency" text NOT NULL DEFAULT 'USD',
  "idempotency_key" text NOT NULL,
  "request_fingerprint" text NOT NULL,
  "expires_at" timestamptz,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "bookings_total_positive" CHECK ("total_cents" > 0),
  CONSTRAINT "bookings_currency_usd" CHECK ("currency" = 'USD'),
  CONSTRAINT "bookings_status_valid" CHECK ("status" IN ('PENDING','CONFIRMED','FAILED','EXPIRED'))
);

CREATE UNIQUE INDEX IF NOT EXISTS "bookings_user_idempotency_uq"
  ON "bookings" ("user_id", "idempotency_key");

CREATE INDEX IF NOT EXISTS "bookings_status_expires_idx"
  ON "bookings" ("status", "expires_at");

CREATE TABLE IF NOT EXISTS "booking_items" (
  "id" uuid PRIMARY KEY NOT NULL DEFAULT gen_random_uuid(),
  "booking_id" uuid NOT NULL,
  "ticket_tier_id" integer NOT NULL,
  "quantity" integer NOT NULL,
  "unit_price_cents" integer NOT NULL,
  "subtotal_cents" integer NOT NULL,
  CONSTRAINT "booking_items_booking_fk" FOREIGN KEY ("booking_id")
    REFERENCES "bookings"("id") ON DELETE CASCADE,
  CONSTRAINT "booking_items_ticket_tier_fk" FOREIGN KEY ("ticket_tier_id")
    REFERENCES "ticket_tiers"("id") ON DELETE RESTRICT,
  CONSTRAINT "booking_items_quantity_positive" CHECK ("quantity" > 0),
  CONSTRAINT "booking_items_unit_price_positive" CHECK ("unit_price_cents" > 0),
  CONSTRAINT "booking_items_subtotal_positive" CHECK ("subtotal_cents" > 0)
);

CREATE UNIQUE INDEX IF NOT EXISTS "booking_items_booking_tier_uq"
  ON "booking_items" ("booking_id", "ticket_tier_id");

CREATE TABLE IF NOT EXISTS "payment_attempts" (
  "id" uuid PRIMARY KEY NOT NULL DEFAULT gen_random_uuid(),
  "booking_id" uuid NOT NULL,
  "status" text NOT NULL,
  "amount_cents" integer NOT NULL,
  "failure_reason" text,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "payment_attempts_booking_fk" FOREIGN KEY ("booking_id")
    REFERENCES "bookings"("id") ON DELETE CASCADE,
  CONSTRAINT "payment_attempts_amount_positive" CHECK ("amount_cents" > 0),
  CONSTRAINT "payment_attempts_status_valid" CHECK ("status" IN ('SUCCESS','FAILED'))
);
