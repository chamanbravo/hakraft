# Concert Ticket Booking System

End-to-end concert ticket booking app. Three ticket tiers (VIP $100, Front Row $50, General Admission $10), simulated payments, no authentication. The core concern is **no double-booking** under concurrent requests, proven with a Testcontainers-backed integration suite against a real Postgres.

---

## Features

- Catalog and live availability API, served by a React SPA.
- Multi-tier booking in one atomic transaction. If any tier is short, the whole booking rolls back.
- `SELECT ... FOR UPDATE` row-level locking on inventory, with a deterministic lock order that rules out deadlocks.
- `CHECK (available_quantity >= 0)` on inventory. Database-level safety net against overbooking.
- Idempotency via `UNIQUE (user_id, idempotency_key)` plus a request fingerprint. Identical retries replay the original booking; mutated retries get 409.
- Simulated payment adapter. Success or failure can be forced per request to exercise both paths.
- Payment runs **outside** the reservation transaction. No row locks held across external calls.
- Reservation expiry sweeper that releases inventory at most once, regardless of how many times it runs.
- Integration suite (Testcontainers plus Postgres 16): 20 concurrent requests on VIP=1 produce exactly one winner.
- SPA with catalog, running total, payment-outcome toggle, confirmation, and error-aware messaging for every documented error code.

---

## Requirements traceability

Every line of the PDF spec mapped to where it lives in the code (functional) or where it is discussed (non-functional).

### Functional (implemented)

| Requirement                                                          | How it is achieved                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| -------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Ticket catalog and tiers: VIP, Front Row, GA**                     | `ticket_tiers` table (name UNIQUE, CHECK price_cents > 0). Three rows seeded by `backend/src/db/seed.ts`.                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| **Pricing: VIP $100 / Front Row $50 / GA $10**                       | Seeded as `priceCents: 10_000 / 5_000 / 1_000`. Prices are read from the DB inside the reservation transaction, so the client cannot influence them.                                                                                                                                                                                                                                                                                                                                                                                                 |
| **Availability: view all available tickets and per-tier quantities** | `GET /api/tickets/availability` returns `{ ticketTierId, name, priceCents, availableQuantity }` per tier. The SPA renders a card per tier with "N left", "Sold out", or "Selling fast" (≤50) tags.                                                                                                                                                                                                                                                                                                                                                   |
| **Booking UI and API, 1 or more per tier**                           | `POST /api/bookings` plus `TicketCatalog.tsx`. Zod validates 1 to 10 line items, 1 to 50 quantity each, no duplicate tier IDs. The SPA's 48x48 stepper caps at `min(10, available)`.                                                                                                                                                                                                                                                                                                                                                                 |
| **No double-booking**                                                | Four layers (see `docs/DATABASE_DESIGN.md` section Concurrency): row-level `SELECT ... FOR UPDATE` in ascending `ticket_tier_id` order prevents deadlocks; `CHECK (available_quantity >= 0)` at the DB layer stops overbooking; `UNIQUE (user_id, idempotency_key)` collapses duplicate requests; state-guarded `WHERE status='PENDING'` transitions make release at most once. **Proven** by `backend/tests/integration/concurrent-single-tier.spec.ts`: 20 concurrent requests on VIP=1 produce exactly one CONFIRMED booking with inventory at 0. |
| **Global users, USD display**                                        | `CHECK (currency = 'USD')` pinned on `bookings`. SPA formats via `Intl.NumberFormat('en-US', { currency: 'USD' })`. UTC timestamps server-side so a client in any time zone sees consistent values. No geo-ip gating, no locale fork.                                                                                                                                                                                                                                                                                                                |

### Non-functional (design intent, not wired up, per the PDF's "discuss in the readme")

| Requirement                     | How it would be achieved                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Where discussed                              |
| ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| **99.99% availability**         | Managed Multi-AZ Postgres primary with synchronous standby (30 to 60 s failover); 3 or more stateless app replicas across 2 or more AZs behind a regional LB; rolling deploys gated on the implemented `/api/health/ready` probe and graceful shutdown; PITR backups with monthly restore drills; Pino logs shipped to an aggregator; Prometheus metrics and OpenTelemetry tracing; SLO-based alerting (not raw error rate). Four nines is about 52 min/yr. Budget breakdown included.                                                                               | [`docs/RELIABILITY.md`](docs/RELIABILITY.md) |
| **1M DAU, 50k concurrent peak** | Stateless app behind an L7 LB with per-user edge rate limiting; CDN-cached catalog and availability (`s-maxage=5, stale-while-revalidate=30`); PgBouncer in transaction mode so connection count stays sane. For drops: edge-level virtual waiting room plus queue-based reservation (Redis Streams, SQS, or Kafka) plus sharded inventory per tier (N lanes per tier, lock contention drops by N). Hot-tier lock contention is the ceiling. Sharding is the fix.                                                                                                    | [`docs/SCALABILITY.md`](docs/SCALABILITY.md) |
| **Booking p95 < 500 ms**        | Analytical budget: about 65 to 75 ms p50 and about 100 ms p95 uncontended, comfortably under 500 ms. Already implemented: payment runs **outside** the reservation transaction (no locks held during the 50 ms call); deterministic lock order (zero deadlock retry overhead); indexes on `UNIQUE (user_id, idempotency_key)` and `UNIQUE (ticket_tier_id)`; money as integer cents. Under contention, `1 / commit_latency` is about 1000 reservations/s per hot tier; above that, shard the tier. Load-test with `k6` or `vegeta` before claiming the number holds. | [`docs/PERFORMANCE.md`](docs/PERFORMANCE.md) |

---

## Stack

- **Backend:** Node 22, TypeScript (strict, including `exactOptionalPropertyTypes`), Express 5, Drizzle ORM, PostgreSQL 16, Zod, Pino, `express-rate-limit`.
- **Frontend:** Vite 5, React 18, TypeScript, Tailwind 3, TanStack Query 5.
- **Testing:** Vitest, Testcontainers (real Postgres), React Testing Library plus jsdom.
- **Infra:** Docker Compose (local Postgres), npm workspaces monorepo.

Drizzle ORM exclusively. No Prisma, no second ORM.

---

## Architecture at a glance

```
┌────────────┐   HTTPS    ┌────────────────────────┐   TCP   ┌──────────────┐
│  React SPA │──────────▶│  Express API (Node 22) │────────▶│ PostgreSQL 16 │
└────────────┘            └────────────────────────┘          └──────────────┘
                                   │
                                   └── Pino structured logs → stdout
```

Modular monolith. Backend modules:

```
backend/src/modules/
├── tickets/        # catalog + availability (read-only)
├── bookings/       # transactional reservation engine
└── payments/       # simulated payment adapter
```

Full architecture plus DB plus API: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md), [`docs/DATABASE_DESIGN.md`](docs/DATABASE_DESIGN.md), [`docs/API_DESIGN.md`](docs/API_DESIGN.md).

---

## Repo layout

```
.
├── backend/              # Express API, Drizzle schema + migrations, booking engine, tests
├── frontend/             # Vite + React + TS + Tailwind SPA
├── docs/
│   ├── ARCHITECTURE.md
│   ├── DATABASE_DESIGN.md
│   ├── API_DESIGN.md
│   ├── SCALABILITY.md    # 1M DAU / 50k concurrent, design discussion
│   ├── RELIABILITY.md    # 99.99% availability, design discussion
│   └── PERFORMANCE.md    # p95 < 500 ms, budget breakdown
├── docker-compose.yml    # Postgres 16
├── .env.example
├── CLAUDE.md             # contributor invariants
└── README.md
```

---

## Prerequisites

- **Node 22** (`.nvmrc` pins it; `nvm use` picks it up).
- **npm 10 or later**.
- **Docker** running. Local dev uses Docker Compose for Postgres; the integration suite uses Testcontainers.

---

## Local setup

```bash
nvm use                                       # reads .nvmrc → 22
npm install                                   # resolves both workspaces
docker compose up -d db                       # Postgres 16 on localhost:5432
cp .env.example .env                          # inspect; defaults work for local Docker
npm --workspace backend run db:migrate        # idempotent
npm --workspace backend run db:seed           # VIP / FRONT_ROW / GA
npm --workspace backend run dev               # API on http://localhost:3000
npm --workspace frontend run dev              # SPA on http://localhost:5173 (proxies /api → :3000)
```

Open http://localhost:5173.

### Environment variables

Documented in [`.env.example`](.env.example).

| Var                           | Default                                             | Meaning                                                            |
| ----------------------------- | --------------------------------------------------- | ------------------------------------------------------------------ |
| `PORT`                        | `3000`                                              | API listen port                                                    |
| `DATABASE_URL`                | `postgres://booking:booking@localhost:5432/booking` | Postgres connection                                                |
| `LOG_LEVEL`                   | `info`                                              | Pino log level                                                     |
| `RESERVATION_TTL_SECONDS`     | `600`                                               | How long a PENDING booking survives before the sweeper releases it |
| `RATE_LIMIT_BOOKINGS_PER_MIN` | `60`                                                | In-process rate limit on `POST /api/bookings`                      |
| `PAYMENT_DEFAULT_OUTCOME`     | `success`                                           | Simulation default when request omits `payment.outcome`            |
| `PAYMENT_LATENCY_MS`          | `50`                                                | Simulated payment-provider latency                                 |

---

## API

Full contract in [`docs/API_DESIGN.md`](docs/API_DESIGN.md). Summary:

| Method | Path                        | Purpose                                                                             |
| ------ | --------------------------- | ----------------------------------------------------------------------------------- |
| GET    | `/api/health`               | Liveness                                                                            |
| GET    | `/api/health/ready`         | Readiness (`SELECT 1`)                                                              |
| GET    | `/api/tickets`              | Catalog                                                                             |
| GET    | `/api/tickets/availability` | Current availability per tier (not authoritative; booking API re-checks under lock) |
| POST   | `/api/bookings`             | Create or idempotently replay a booking                                             |
| GET    | `/api/bookings/:id`         | Full booking                                                                        |
| GET    | `/api/bookings/:id/status`  | Status only                                                                         |

Response envelope: `{ "data": ... }` on success, `{ "error": { "code", "message", "details?", "requestId?" } }` on failure. Every response carries an `X-Request-Id`.

### Example: create a booking

```bash
curl -X POST http://localhost:3000/api/bookings \
  -H 'Content-Type: application/json' \
  -d '{
    "userId": "user_demo",
    "idempotencyKey": "'"$(uuidgen)"'",
    "items": [
      { "ticketTierId": 1, "quantity": 2 },
      { "ticketTierId": 3, "quantity": 5 }
    ],
    "payment": { "outcome": "success" }
  }'
```

Expected: `201 Created`, `data.status = "CONFIRMED"`, `data.totalCents = 25000`.

Force a decline: `"payment": { "outcome": "failure" }` returns `422 PAYMENT_FAILED`, inventory restored.

---

## Booking workflow

```
                 ┌─────────────────────────┐
  client POST    │  idempotency lookup     │  match → replay (200)
 /api/bookings → │  (user_id, key)         │  mismatch → 409 IDEMPOTENCY_CONFLICT
                 └────────────┬────────────┘
                              │ new
                              ▼
                 ┌────────────────────────────────────────┐
                 │ RESERVATION TRANSACTION                │
                 │  1. SELECT FOR UPDATE on inventory     │
                 │     ORDER BY ticket_tier_id ASC        │  ← deterministic lock order
                 │  2. check availability per tier        │
                 │  3. compute totals from DB prices      │
                 │  4. INSERT bookings (PENDING)          │  ← UNIQUE (user_id, key) collapses dups
                 │  5. INSERT booking_items               │
                 │  6. UPDATE inventory DECREMENT         │  ← CHECK (>= 0) is the safety net
                 │  COMMIT                                │
                 └────────────┬───────────────────────────┘
                              │
                              ▼
                 ┌─────────────────────────┐
                 │ payment adapter         │  ← OUTSIDE transaction, no locks held
                 │ (simulated, 50 ms)      │
                 └────┬────────────────┬───┘
                  SUCCESS           FAILURE
                      │                │
                      ▼                ▼
          PENDING → CONFIRMED   PENDING → FAILED
          (state-guarded)      + restore inventory
                               (state-guarded, idempotent)
```

---

## Concurrency protection strategy

The one non-negotiable: **two users cannot successfully reserve the same inventory unit.** Full proof in [`docs/DATABASE_DESIGN.md`](docs/DATABASE_DESIGN.md) section Concurrency. Four layers:

1. **Row-level pessimistic locks.** Reservation locks all requested inventory rows with `SELECT ... FOR UPDATE`. Any concurrent reservation waits.
2. **Deterministic lock order.** Rows are locked in ascending `ticket_tier_id` order, so two multi-tier reservations touching the same tiers cannot deadlock.
3. **DB CHECK constraint.** `CHECK (available_quantity >= 0)`. If service logic had a bug, the `UPDATE` would raise `23514 check_violation` and the transaction would abort. Overbooking is not expressible in the DB state.
4. **State-guarded transitions.** Confirming or releasing always carries `WHERE status = 'PENDING'`. Repeated or racing callers do not double-release inventory.

Proven by `backend/tests/integration/concurrent-single-tier.spec.ts`: 20 concurrent requests on VIP=1 produce exactly one CONFIRMED booking with inventory at 0.

## Idempotency strategy

`UNIQUE (user_id, idempotency_key)` on `bookings` plus a SHA-256 fingerprint of the normalized request body:

- Identical retry: service returns the original booking (200 OK).
- Mutated retry (same key, different payload): 409 `IDEMPOTENCY_CONFLICT`.
- Concurrent duplicates: loser catches `23505 unique_violation`, re-reads, returns the winner's booking.

The frontend holds the idempotency key stable across submit retries of the same intent. It rotates only after a confirmed booking or when the user clicks "Book more tickets".

---

## Payment simulation

`backend/src/modules/payments/payment.adapter.ts`:

- Deterministic: the request can carry `payment.outcome = "success" | "failure" | "random"`.
- Default comes from `PAYMENT_DEFAULT_OUTCOME`.
- Configurable latency (`PAYMENT_LATENCY_MS`) to simulate a real provider's p95.
- Always runs **after** the reservation transaction commits. No inventory lock held across the call.

In production, the outcome flag would be stripped at the edge and the adapter would call Stripe, Adyen, or a similar provider with the same interface.

---

## Testing

```bash
npm --workspace backend test                  # unit + integration
npm --workspace backend run test:unit         # fast, no Docker needed
npm --workspace backend run test:integration  # Testcontainers, needs Docker running
npm --workspace frontend test                 # vitest + RTL
```

The integration suite boots a fresh `postgres:16-alpine` container per run, applies the committed migrations, exercises the engine, and tears the container down. No side-effects on your dev database.

| File                                                       | What it proves                                                                                           |
| ---------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `backend/tests/unit/booking-fingerprint.test.ts`           | Request fingerprint is order-independent and payload-sensitive.                                          |
| `backend/tests/integration/concurrent-single-tier.spec.ts` | 20 parallel requests on VIP=1 produce exactly one CONFIRMED booking; payment failure restores inventory. |
| `backend/tests/integration/concurrent-multi-tier.spec.ts`  | 30 overlapping two-tier requests with reversed input order don't deadlock.                               |
| `backend/tests/integration/idempotency.spec.ts`            | Identical replay returns original; mutated replay returns 409; concurrent duplicates collapse to one.    |
| `backend/tests/integration/expiry.spec.ts`                 | Sweeper transitions PENDING to EXPIRED, restores inventory, idempotent.                                  |
| `backend/tests/integration/insufficient-inventory.spec.ts` | Multi-tier booking aborts atomically when any tier is short.                                             |
| `frontend/src/components/QuantitySelector.test.tsx`        | Stepper caps at min(10, available); disabled at bounds.                                                  |
| `frontend/src/components/TicketCatalog.test.tsx`           | Disabled book button, failed-payment alert plus clear-on-change, confirmation state.                     |

---

## Design-intent docs (non-functional requirements)

The assignment asks for discussion of scale, availability, and performance in the readme. Full discussion is split out for readability:

- [`docs/SCALABILITY.md`](docs/SCALABILITY.md). Serving 1M DAU and 50k concurrent via stateless app, CDN edge, sharded inventory, and queue-based admission for drops.
- [`docs/RELIABILITY.md`](docs/RELIABILITY.md). Hitting 99.99% via Multi-AZ Postgres, 3 or more app replicas, rolling deploys, observability, and DR drills.
- [`docs/PERFORMANCE.md`](docs/PERFORMANCE.md). Booking p95 < 500 ms. Analytical latency budget (about 65 to 75 ms p50 uncontended), hot-inventory contention as the dominant risk, and the fixes that address it.

Each doc is explicit about what is implemented versus what is design intent. Nothing in them is claimed to work until load-tested.

---

## Trade-offs and decisions

- **Pessimistic row locking, not `SERIALIZABLE` isolation.** Row locks are more predictable than retries on `40001 serialization_failure`. Lock contention on a hot tier is the ceiling. Sharding (see `SCALABILITY.md`) is the fix if we hit it.
- **One `inventory` row per tier.** Simplest correct design. Would shard per-tier for extreme drops.
- **Tier-fungible inventory, not seat-level.** Matches the PDF's "same ticket" phrasing. Seat selection would need a `seats` table with per-seat status.
- **Money as integer cents.** No floats anywhere.
- **Prices come from the DB, not the client.** Client-supplied prices are ignored. Totals are computed under the lock from `ticket_tiers.price_cents`.
- **Hand-authored SQL migration plus a thin runner.** `drizzle-kit` is wired in (`npm run db:generate`), but the committed migration is hand-authored SQL so the repo is reproducible without a running DB at generation time.
- **React Hook Form omitted.** The booking form is three numeric steppers and a radio pair. RHF would add ceremony without buying anything.
- **In-process rate limiter for the API.** Useful locally. In production this moves to the edge or a shared Redis-backed limiter.
- **No Redis.** The problem does not demand it. Adding it for the sake of looking "production-grade" would be overengineering.
- **Modular monolith.** Microservices are explicitly out of scope. Nothing in the problem demands independent deployability.

---

## Known limitations

- **No authentication.** `userId` is trusted from the request body (mocked, per the PDF).
- **No real payment provider.** Simulated success or failure controlled by the request.
- **No load test.** Numbers in `docs/PERFORMANCE.md` are analytical.
- **In-process rate limiter is per-instance.** Accurate only when running a single backend process.
- **No zero-downtime migration tooling.** The migrator applies eagerly.
- **Single implicit event.** No admin UI. Tiers are seeded once.
- **Not deployed anywhere.** Docker Compose for local. See `docs/SCALABILITY.md` for the deployment story.
