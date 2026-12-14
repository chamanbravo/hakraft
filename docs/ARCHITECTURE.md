# Architecture

## Shape

Modular monolith. Two deployable units: a React SPA (`frontend/`) and an Express HTTP API (`backend/`). PostgreSQL is the single source of truth for inventory and bookings.

```
┌────────────┐   HTTPS    ┌────────────────────────┐   TCP   ┌──────────────┐
│  React SPA │──────────▶│  Express API (Node 22) │────────▶│ PostgreSQL 16 │
└────────────┘            └────────────────────────┘          └──────────────┘
                                   │
                                   └── Pino structured logs → stdout
```

No Redis, no queue, no microservices. The assignment is open-ended and the monolith is the simplest thing that hits the correctness bar. Scaling is a README discussion (`SCALABILITY.md`).

## Backend module boundaries

```
backend/src/
├── config/         # env parsing + validated config
├── db/             # Drizzle schema, migrations, pool
├── modules/
│   ├── tickets/    # read-only catalog + availability
│   ├── bookings/   # transactional reservation engine (the interesting module)
│   └── payments/   # simulated payment adapter
├── middleware/     # request id, central error handler
├── shared/         # logger, errors, http helpers
├── app.ts          # Express wiring (no listen())
└── server.ts       # listen() + graceful shutdown
```

Controllers are thin: HTTP, then Zod validation, then a service call, then an HTTP response. Business rules live in services. The booking service is the only module that mutates inventory.

## Request lifecycle

```
client → pino-http (req-id, log) → rate limit → route → Zod validate
       → service (opens transaction) → Drizzle → Postgres
       → response → central error handler
```

Every response is `{ data } | { error: { code, message, details?, requestId? } }`. Stack traces never cross the wire.

## Concurrency contract

The booking engine is the whole reason this project exists. See `DATABASE_DESIGN.md` section Concurrency for the full proof. Headlines:

1. **PostgreSQL is authoritative.** Inventory lives in one row per tier and is mutated only inside a transaction holding `SELECT ... FOR UPDATE` on that row.
2. **Deterministic lock order.** Multi-tier reservations lock inventory rows in ascending `ticket_tier_id` order. Prevents AB/BA deadlocks.
3. **Belt and braces.** `CHECK (available_quantity >= 0)` is the last line of defence. Any code path that would overbook aborts the transaction.
4. **Idempotency at the DB level.** `UNIQUE (user_id, idempotency_key)` on `bookings`. Retries find the original row; concurrent duplicates lose the insert race and the loser returns the winner's booking.
5. **Payment is never inside the reservation transaction.** The reservation commits a PENDING booking, releases its locks, then calls the simulated payment adapter. On success, a second short transaction flips PENDING to CONFIRMED. On failure, it flips PENDING to FAILED and restores inventory atomically.
6. **Reservation expiry.** PENDING bookings carry `expires_at`. A sweeper atomically transitions PENDING to EXPIRED and restores inventory. The state-transition guard (`WHERE status = 'PENDING'`) makes release at most once.

## Technology choices

| Choice | Reason |
|---|---|
| Postgres | Row-level locking and CHECK constraints are the right tools for this problem. |
| Drizzle ORM | Type-safe schema, supports `.for('update')`, and the `sql` escape hatch for anything it doesn't model. No Prisma. |
| Express 5 | Well-understood, async-aware default error propagation. No need for Fastify's perf story here. |
| Pino | Structured logs, cheap enough to leave at `info` in hot paths. |
| Zod | One schema definition drives both request validation and TS types. |
| Vitest + Testcontainers | Integration tests run against a real Postgres per suite. The concurrency test needs real MVCC, not a mock. |
| Vite + React + Tailwind | Fast iteration, no UI library. |

## Explicit non-goals

- No authentication. User id is read from the request body (mocked, per the PDF).
- No real payment gateway. Deterministic simulation via request flag.
- No horizontal scaling wiring. See `SCALABILITY.md`.
- No admin UI or event management. Tiers are seeded once.
- No seat assignment. Inventory is tier-level quantity. "Same ticket" reads as tier-fungible.
