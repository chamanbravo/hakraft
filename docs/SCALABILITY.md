# Scalability

Design targets from the assignment: about 1,000,000 DAU, peak about 50,000 concurrent users, globally distributed. The take-home is a single-region monolith. This doc explains what would change to reach those numbers. **Nothing here is wired up in the current repo.** It is design intent, called out per the PDF's "discuss in the readme" ask.

## Where the system already helps

Four properties of the implemented engine survive scaling:

1. **Stateless HTTP.** The API carries no session state. Scale out by adding instances behind a load balancer. No sticky sessions needed.
2. **Short transactions.** Reservations hold inventory locks only long enough to lock, validate, decrement, and insert. No external I/O inside the transaction.
3. **Deterministic lock order.** Multi-tier reservations lock inventory rows in ascending `ticket_tier_id` order. Contention scales with the hottest tier, not the number of tiers in the request.
4. **DB-enforced invariants.** `CHECK (available_quantity >= 0)` and `UNIQUE (user_id, idempotency_key)` cannot be bypassed by a buggy caller, a replica, or a cache.

## Serving 1M DAU

Rule of thumb: 1M DAU is about 12 req/s sustained if evenly spread, but booking traffic is spiky (drops, reminders, noon sales). Plan for the spike.

**App tier**

- Run `backend/` as a stateless container. Horizontally scale behind an L7 load balancer (ALB, Cloud Run, mesh ingress). Target low single-digit container CPU on average so spikes do not lag the autoscaler.
- The `postgres-js` pool caps at `max: 20` per instance. Multiply by replica count. Keep total open connections under Postgres's effective ceiling (see DB tier).
- Terminate TLS at the LB. One container per core. Node is single-threaded per process.

**Catalog traffic**

- `GET /api/tickets` is immutable once seeded. Cache at the CDN with a long TTL.
- `GET /api/tickets/availability` tolerates seconds of staleness. Cache at the edge for 1 to 5 s. The booking API re-checks under lock, so stale availability cannot cause overbooking (worst case: user submits and gets `INSUFFICIENT_INVENTORY`).
- Add ETag plus `Cache-Control: s-maxage=5, stale-while-revalidate=30`.

**Booking traffic**

- Cannot be cached. Must hit the DB for the lock.
- Capacity is governed by hottest-tier contention (see "Hot inventory" below).
- Add per-user rate limiting at the edge. The in-process limiter is per-instance only.

**Database**

- One Postgres primary is the correctness-critical node. Target a sizeable instance (e.g. db.r6g.2xlarge) with a replica for read traffic (catalog, availability, booking status).
- PgBouncer in `transaction` mode so a fleet of app instances shares far fewer physical Postgres connections.
- Partitioning is unnecessary at this scale. A few tables max out at low millions of rows.

**Static assets**

- `frontend/` is a static bundle. Serve from a CDN. Vite output is content-hashed.

## Peak 50k concurrent users

"Concurrent" here almost always means "queued for a drop." Three strategies, stacked:

1. **Admission control at the edge.** A virtual waiting room (CloudFront Functions, Cloudflare Waiting Room, or a custom queue in front of the LB) admits N users per second so the app and DB see a shaped load curve. 50k concurrent viewers do not translate to 50k concurrent bookings.
2. **Queue-based reservation.** For highly contested tiers, accept the booking request into a durable queue (SQS, Kafka, Redis Streams). A bounded worker pool pops requests and does the transactional reservation. Clients poll `/api/bookings/:id/status` for the outcome. Caps DB lock contention regardless of client rate.
3. **Shard inventory per tier.** The implemented schema uses one inventory row per tier. If a single tier is pathologically hot (one VIP tier for 50k people), split inventory into multiple rows per tier (e.g. 100 lanes, one per shard). Reserve against the lane with the most remaining capacity. Each shard carries its own lock, so contention drops by 100x.

### Hot inventory

The reservation transaction serializes updates to `inventory` row-by-tier. Measured ceiling depends on commit latency. A typical managed Postgres does single-digit-ms commits, so one hot tier can process about 500 to 1000 reservations/s before contention becomes the bottleneck. Beyond that, sharding is the fix.

## Global users

- Edge-cached catalog and availability via CDN POPs close to the user.
- Single authoritative write region for inventory. Clients hit the nearest API edge. The API's inventory write path proxies to the write region. Latency cost is paid once per booking. That is acceptable because bookings are infrequent per user and the user is already expecting a "processing" step.
- Read replicas in each major region for catalog and booking status reads.
- Pin UTC timestamps server-side. The SPA formats for local time zone. Currency is pinned to USD by `CHECK (currency = 'USD')`.
- No multi-master for inventory. Multi-master writes plus strong consistency on a scarce resource are not a well-trodden problem. The correctness story is easier with a single writer.

## What breaks first

If we went to production today without the above:

1. **Postgres connection exhaustion** when app replicas multiply. Fix: PgBouncer.
2. **In-process rate limiter is per-instance.** Fix: edge limiter or shared Redis store.
3. **Noisy neighbors on `/api/tickets/availability`** flood the DB. Fix: CDN plus short TTL.
4. **Lock contention on a hot tier** caps throughput at about 1k/s for that tier. Fix: sharded inventory rows plus queue-based submit.
5. **Single-AZ failure takes the DB down.** Fix: Multi-AZ primary plus automated failover (see `RELIABILITY.md`).
