# Performance

Target from the assignment: **Booking API p95 < 500 ms**. This doc inventories the latency budget, where the implemented code already hits the target, and what moves first under load. No load test was run. The numbers below are analytical and should be validated with a real benchmark before claiming compliance.

## Latency budget (booking request)

What a `POST /api/bookings` has to do, in order:

| Step | Expected cost | Notes |
|---|---|---|
| TLS and HTTP parse | 1 to 3 ms | LB or edge terminates TLS. Node sees HTTP/1.1 keep-alive. |
| Zod validation | <1 ms | Small schema, zero I/O. |
| Idempotency lookup (`SELECT ... WHERE user_id = ? AND key = ?`) | 1 to 2 ms | Uses the `UNIQUE` index. |
| Lock inventory rows (`SELECT ... FOR UPDATE ORDER BY ticket_tier_id`) | 1 to 3 ms uncontended. **Lock wait under contention.** | Dominant cost in a hot drop. See "Hot inventory". |
| Compute totals and validate | <1 ms | Pure CPU. |
| Insert booking and items | 2 to 4 ms | Two statements. |
| Update inventory rows | 1 to 3 ms | One UPDATE per tier. Typical bookings touch 1 to 3 tiers. |
| Commit | 1 to 3 ms | fsync. |
| Simulated payment call | 50 ms | Configured via `PAYMENT_LATENCY_MS`. Real payment provider is a p95 unknown. |
| Finalize PENDING to CONFIRMED | 2 to 4 ms | One UPDATE plus one INSERT. |
| JSON serialization and response | <1 ms | |

**Uncontended total.** About 65 to 75 ms p50, about 100 ms p95. Comfortably inside the 500 ms budget.

**With a real payment provider.** Add the provider's p95. Stripe-class providers sit around 150 to 300 ms p95. The budget still closes.

**Under contention.** Lock-wait dominates (see below).

## Where the code helps

- **Payment is not inside the reservation transaction.** The 50 ms payment call does not hold any row locks. If it were inside, every concurrent reservation on the same tiers would wait for it.
- **Deterministic lock order.** Multi-tier reservations never deadlock, so there is zero retry overhead from `40P01 deadlock_detected`.
- **Indexes cover the hot paths.**
  - `UNIQUE (user_id, idempotency_key)` gives O(log n) idempotency lookup.
  - `UNIQUE (ticket_tier_id)` on inventory gives O(log n) lock acquisition per tier.
  - `(status, expires_at)` on bookings gives an efficient sweeper scan.
- **Short transactions.** Measured by lines of SQL, not by external I/O. Keeps p95 close to p50.
- **Money as integer cents.** Zero floating-point surprises and faster comparisons.

## Hot inventory, where the budget blows

The single serialization point for a tier is the row-level lock on `inventory` for that tier. Once concurrent reservation attempts queue on that lock, throughput for the tier is bounded by `1 / commit_latency`. On a typical managed Postgres with about 1 ms commits that is about 1000 reservations/s for the tier. Above that, additional requests wait and p95 climbs.

This is the dominant scaling risk for drops, not CPU or network.

**Fixes**

- **Shard inventory per tier.** Replace the single row per tier with N lanes. Reservation picks one. Each lane has its own lock, so contention drops by N. See `SCALABILITY.md` section Hot inventory.
- **Queue-based reservation.** Admit requests into a queue. A bounded worker pool does the reservation. Queue depth plus worker rate becomes the throughput ceiling, independent of API request rate.
- **Faster commits.** A dedicated primary on local-NVMe with `synchronous_commit=off` is not safe for ticketing. Keep durable commits on.

## Where to spend performance effort

In order of expected ROI:

1. **Load test the reservation path with `k6` or `vegeta`** against a Postgres sized like production. The analytical budget is worthless until measured.
2. **Add a histogram of `POST /api/bookings` latency** and alert on p95 > 300 ms (early warning before the 500 ms SLO).
3. **Monitor DB lock waits** (`pg_stat_activity.wait_event = 'relation'` or `'transactionid'`). Sustained waits are the signal to shard.
4. **Right-size the connection pool.** The default `max: 20` is for one app instance. Under PgBouncer, lower the per-instance pool and let Bouncer multiplex.
5. **Kernel and TCP tuning on the LB-to-app hop** matters less than the above and should not be touched until all of the above are instrumented.

## Things that look slow and aren't

- **Idempotency lookup before the reservation transaction.** Two round trips (lookup plus reserve) is intentional. It lets the fast-path (identical retry) short-circuit without taking any inventory lock. A single-trip "INSERT ... ON CONFLICT" variant would be marginally fewer round trips but worse under hot contention because the failed insert still takes a brief row lock.
- **Separate `payment_attempts` table.** Append-only. One row per attempt. An index is unnecessary at this scale. Most bookings have 0 or 1 attempts, and lookups go through `booking_id`.

## Not implemented

- Load tests.
- Prometheus histograms or OpenTelemetry spans.
- Response caching for `GET /api/tickets/availability`.
- PgBouncer or server-side connection pooling.
- Per-tier inventory sharding.

All are additive. The current architecture does not need to change to enable any of them.
