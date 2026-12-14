# Database design

PostgreSQL 16. Drizzle ORM. Money is stored as integer cents. Never float.

## ER sketch

```
ticket_tiers 1 ─── 1 inventory
      │
      └──1 ─── n booking_items n ─── 1 bookings 1 ─── n payment_attempts
```

## Tables

### `ticket_tiers`

| Column | Type | Constraints |
|---|---|---|
| `id` | serial | PK |
| `name` | text | UNIQUE, NOT NULL |
| `price_cents` | integer | NOT NULL, CHECK > 0 |
| `total_quantity` | integer | NOT NULL, CHECK >= 0 |
| `created_at` | timestamptz | NOT NULL DEFAULT now() |
| `updated_at` | timestamptz | NOT NULL DEFAULT now() |

Static. Three seeded rows for VIP, Front Row, and GA. `total_quantity` is the configured ceiling. It does not move once seeded.

### `inventory`

| Column | Type | Constraints |
|---|---|---|
| `id` | serial | PK |
| `ticket_tier_id` | integer | NOT NULL, FK to `ticket_tiers.id`, UNIQUE |
| `available_quantity` | integer | NOT NULL, **CHECK >= 0** |
| `updated_at` | timestamptz | NOT NULL DEFAULT now() |

One row per tier. `UNIQUE (ticket_tier_id)` enforces the 1:1. The CHECK is the safety net. Even if the application logic is wrong, Postgres refuses to let `available_quantity` go negative.

Why a separate `inventory` table rather than a column on `ticket_tiers`? Lock scope. Reservations lock only inventory rows. Catalog reads never block.

### `bookings`

| Column | Type | Constraints |
|---|---|---|
| `id` | uuid | PK, DEFAULT `gen_random_uuid()` |
| `user_id` | text | NOT NULL |
| `status` | text | NOT NULL, CHECK IN ('PENDING','CONFIRMED','FAILED','EXPIRED') |
| `total_cents` | integer | NOT NULL, CHECK > 0 |
| `currency` | text | NOT NULL DEFAULT 'USD', CHECK = 'USD' |
| `idempotency_key` | text | NOT NULL |
| `request_fingerprint` | text | NOT NULL |
| `expires_at` | timestamptz | NULL |
| `created_at` | timestamptz | NOT NULL DEFAULT now() |
| `updated_at` | timestamptz | NOT NULL DEFAULT now() |

Indexes:
- `UNIQUE (user_id, idempotency_key)`. The sole mechanism that prevents duplicate bookings under concurrent retries.
- `(status, expires_at)`. Supports the expiry sweeper.

`request_fingerprint` is a stable hash of the normalized request body (sorted items, quantities, total). A retry with the same key must carry the same fingerprint, otherwise we reject with 409. Prevents accidental payload drift and shields against a caller reusing a key.

### `booking_items`

| Column | Type | Constraints |
|---|---|---|
| `id` | uuid | PK, DEFAULT `gen_random_uuid()` |
| `booking_id` | uuid | NOT NULL, FK to `bookings.id` ON DELETE CASCADE |
| `ticket_tier_id` | integer | NOT NULL, FK to `ticket_tiers.id` |
| `quantity` | integer | NOT NULL, CHECK > 0 |
| `unit_price_cents` | integer | NOT NULL, CHECK > 0 |
| `subtotal_cents` | integer | NOT NULL, CHECK > 0 |

`UNIQUE (booking_id, ticket_tier_id)`. One line per tier per booking.

`unit_price_cents` is captured at purchase time from `ticket_tiers.price_cents`. If pricing ever changes, historical bookings keep the price they were quoted.

### `payment_attempts`

| Column | Type | Constraints |
|---|---|---|
| `id` | uuid | PK, DEFAULT `gen_random_uuid()` |
| `booking_id` | uuid | NOT NULL, FK to `bookings.id` ON DELETE CASCADE |
| `status` | text | NOT NULL, CHECK IN ('SUCCESS','FAILED') |
| `amount_cents` | integer | NOT NULL, CHECK > 0 |
| `failure_reason` | text | NULL |
| `created_at` | timestamptz | NOT NULL DEFAULT now() |

Append-only log of simulation results. A booking may have zero attempts (expired before payment) or one (normal flow).

## Concurrency

### Lock primitive: `SELECT ... FOR UPDATE` on `inventory`

Inside the reservation transaction, the service issues:

```sql
SELECT ticket_tier_id, available_quantity
  FROM inventory
 WHERE ticket_tier_id = ANY($1)
 ORDER BY ticket_tier_id ASC
   FOR UPDATE;
```

The `ORDER BY ticket_tier_id ASC` is the deterministic lock order. Two reservations overlapping on the same tiers acquire locks in the same sequence, so AB/BA deadlocks are ruled out.

### Overbooking impossibility proof (two checks)

1. **Service-level check.** After the lock, the service compares requested quantities to `available_quantity` and refuses if any tier is short.
2. **Database-level check.** `UPDATE inventory SET available_quantity = available_quantity - $qty` is followed by `CHECK (available_quantity >= 0)`. If the service-level check were wrong, step 2 would still abort the transaction with `23514 check_violation`. The booking engine logs loudly and lets the error surface as 500. A CHECK fire is a bug, not a user-facing shortage.

Both guarantees run inside a single `BEGIN ... COMMIT`. If either fails, the whole reservation rolls back atomically: booking row, items, and inventory decrement.

### Idempotency

The unique constraint `UNIQUE (user_id, idempotency_key)` is the source of truth. The service algorithm:

1. Look up any existing booking for `(user_id, idempotency_key)`.
2. If found, compare `request_fingerprint`. Match returns the existing booking (200). Mismatch returns 409 Conflict (same key, different payload).
3. If not found, proceed with reservation. The final INSERT INTO bookings may still race another request. If it hits `23505` (unique violation), the service catches it, re-reads the winning row, and returns that (or throws 409 if the fingerprint differs).

Handles all three cases: identical retry, tampered retry, and exact-duplicate concurrent request.

### Payment is not inside the lock

Reservation holds the inventory lock for microseconds: just the time Postgres needs to lock the rows, validate, decrement, insert the booking and items, and commit. Payment simulation runs **after** the reservation commits. No external call ever happens while a row lock is held.

### Release-on-failure

When payment fails or a sweeper runs on an expired booking:

```sql
BEGIN;
UPDATE bookings
   SET status='FAILED' /* or 'EXPIRED' */, updated_at=now()
 WHERE id=$1 AND status='PENDING';
-- 0 rows: someone else resolved it already. Noop.
-- 1 row: restore inventory in deterministic tier order:
SELECT ... FROM inventory WHERE ticket_tier_id = ANY(...) ORDER BY ticket_tier_id FOR UPDATE;
UPDATE inventory SET available_quantity = available_quantity + $qty WHERE ticket_tier_id = $id;
INSERT INTO payment_attempts (...) VALUES ('FAILED', ...);  -- only on payment-fail path
COMMIT;
```

The `WHERE status='PENDING'` guard makes release at most once regardless of how many times the sweeper or the payment-failure path runs.

## What this schema does not do

- **No seat-level inventory.** "VIP qty 5" is 5 fungible units, not 5 specific seats.
- **No multi-event support.** One implicit event. An `events` table would sit above `ticket_tiers` if needed.
- **No currency conversion.** `currency = 'USD'` is pinned by CHECK.
