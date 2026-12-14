# Reliability

Design target: 99.99% availability (four nines, about 52 minutes of downtime per year). The implemented code does not hit four nines by itself. This doc says what to add and why. The architectural properties already in place make that path realistic.

## What the current code gives you

- **Health and readiness split.** `/api/health` is liveness. `/api/health/ready` runs `SELECT 1` through the pool. An LB uses `/api/health/ready` so a replica with a broken DB connection drains automatically.
- **Graceful shutdown.** `src/server.ts` catches SIGTERM and SIGINT, stops accepting new connections, drains in-flight ones, closes the DB pool, and exits. Hard-exit after 10 s if drain hangs. Zero-downtime deploys work with `terminationGracePeriodSeconds: 15` in Kubernetes or ECS task deregistration.
- **DB-enforced invariants.** A crash mid-transaction cannot leave inventory in an incorrect state. Atomic commits plus `CHECK` plus `UNIQUE` keep the DB consistent.
- **Idempotent release.** Any PENDING booking that was never finalized (worker crash, LB timeout) is swept by `BookingService.sweepExpired()` without risk of double-release. The state-guarded `UPDATE ... WHERE status = 'PENDING'` makes release at most once.

## What a production cut needs

### Database

Postgres is the single point that cannot fail without outage.

- **Managed Multi-AZ primary** with synchronous standby (RDS Multi-AZ, Cloud SQL HA, Aurora). Automatic failover in 30 to 60 seconds.
- **Point-in-time recovery** enabled. Daily full backups plus WAL archival. Target RPO = 5 min, RTO = 5 min.
- **Connection failover** handled by the driver (`postgres-js` reconnects) plus an endpoint that always points at the current primary.
- **Read replicas** for catalog, availability, and booking-status reads. The booking write path always hits the primary.

A failover costs us the handful of in-flight reservations (uncommitted transactions roll back). That is fine. The frontend sees 5xx, the user retries with the same idempotency key, the retry lands on the new primary.

### App tier

- **3 or more replicas across 2 or more AZs** behind a regional LB. A single-instance deploy loses 100% availability the instant the instance restarts. Three across AZs survive the LB killing one for rolling deploy or AZ failure.
- **Rolling deploys.** Readiness probe on `/api/health/ready`.
- **Autoscaling** on CPU or RPS. Scale out early, in late. Bookings tolerate an oversized fleet better than an undersized one.

### Blast-radius isolation

- **Rate limit on `POST /api/bookings`** at the edge *and* in-process (already present). A buggy script or scraper cannot DOS the booking path.
- **Request size cap.** Already in place (`express.json({ limit: '32kb' })`).
- **Timeout everywhere.** DB pool has `connect_timeout: 10`. Add a request-level deadline (e.g. 5 s for booking endpoints, 2 s for reads) so a slow query cannot pile up connections forever.

### Observability

- **Structured logs via Pino.** In prod, ship to CloudWatch Logs, Datadog, or Loki. Alert on error rate and `INTERNAL_ERROR` log volume.
- **Metrics.** Add `prom-client` on `/metrics`. Watch: request rate and latency histogram by route, DB pool saturation, lock-wait time (Postgres `pg_stat_activity`), and `inventory.available_quantity = 0` count per tier.
- **Tracing.** OpenTelemetry middleware on Express plus instrumented `postgres-js`. Required for diagnosing why a booking is slow: lock wait, query time, or Node event loop.
- **SLO.** 99.9% success rate on `POST /api/bookings` over 1 h. 99.9% latency < 500 ms p95. Page on SLO burn rate, not on error rate alone.

### Disaster recovery

- **Backups tested.** A backup you have not restored is a backup that does not exist. Monthly restore drill into a staging DB.
- **Runbook** for Postgres failover, LB misconfig, surge traffic, and bad deploy rollback.
- **Chaos-light testing.** Periodic LB health-check failure drill in staging to confirm the readiness probe drains the bad instance.

## Where the four-nines budget goes

52 minutes/year is about 5 seconds/hour. Realistic burn:

| Source | Expected consumption |
|---|---|
| DB failover | 30 to 60 s per event, 1 to 2 events/year. About 2 min/yr. |
| Rolling deploy with bugs | 0 if healthy, about 5 min if rollback needed. 2 to 3 bad deploys/year. About 10 min/yr. |
| Cloud provider zone impairment | 1/year is a reasonable planning number. About 5 min if multi-AZ handles it, otherwise much more. |
| Code bugs that hit the error path | Variable. The long tail observability catches. |
| Full-region outage | Not on the four-nines budget. Multi-region active/passive is a separate, much larger project. |

Automated failover plus multi-AZ plus fast rollback consumes most of the budget. The rest is unknowns.

## Non-goals

- **Multi-region active/active for inventory.** Strong consistency on a scarce resource is easier with a single writer. Hot-standby in a second region is a reasonable add. Active/active is not.
- **Zero-downtime schema migrations.** The migration runner applies changes eagerly. A production system would gate every migration through a two-phase deploy (expand, migrate, contract). Not implemented.
