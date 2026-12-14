# API design

Base URL: `/api`. All request and response bodies are JSON. Money is sent as integer cents under keys ending in `Cents`.

## Response envelope

Success:

```json
{ "data": <payload> }
```

Error:

```json
{
  "error": {
    "code": "SNAKE_CASE_CODE",
    "message": "Human-readable short sentence.",
    "details": { /* optional, structured. Never a stack trace. */ },
    "requestId": "uuid"
  }
}
```

Every request carries an `X-Request-Id` header (echoed in the response and the structured log).

## Endpoints

### `GET /api/health`

Liveness. 200 `{ data: { status: "ok" } }`.

### `GET /api/health/ready`

Readiness. Runs `SELECT 1`. 200 when reachable, 503 otherwise.

### `GET /api/tickets`

Catalog.

```json
{
  "data": [
    { "id": 1, "name": "VIP",       "priceCents": 10000 },
    { "id": 2, "name": "FRONT_ROW", "priceCents": 5000  },
    { "id": 3, "name": "GA",        "priceCents": 1000  }
  ]
}
```

### `GET /api/tickets/availability`

Current inventory per tier. Not authoritative. It is a read, and inventory can change before the booking commits. The booking API re-checks under lock.

```json
{
  "data": [
    { "ticketTierId": 1, "name": "VIP",       "priceCents": 10000, "availableQuantity": 42 },
    { "ticketTierId": 2, "name": "FRONT_ROW", "priceCents": 5000,  "availableQuantity": 180 },
    { "ticketTierId": 3, "name": "GA",        "priceCents": 1000,  "availableQuantity": 950 }
  ]
}
```

### `POST /api/bookings`

Create a booking.

Request:

```json
{
  "userId": "user_123",
  "idempotencyKey": "6f4c...-uuid",
  "items": [
    { "ticketTierId": 1, "quantity": 2 },
    { "ticketTierId": 3, "quantity": 5 }
  ],
  "payment": { "outcome": "success" }
}
```

- `userId`: non-empty string, at most 64 chars.
- `idempotencyKey`: non-empty string, at most 128 chars. Same `(userId, idempotencyKey)` returns the original booking.
- `items`: 1 to 10 entries. `quantity` 1 to 50. No duplicate tier IDs.
- `payment.outcome`: optional. `"success"` (default), `"failure"`, or `"random"`. Test hook. Production would strip this at the edge and use a real provider.

Response 201 (new booking):

```json
{
  "data": {
    "id": "0192...-uuid",
    "status": "CONFIRMED",
    "userId": "user_123",
    "totalCents": 25000,
    "currency": "USD",
    "items": [
      { "ticketTierId": 1, "name": "VIP", "quantity": 2, "unitPriceCents": 10000, "subtotalCents": 20000 },
      { "ticketTierId": 3, "name": "GA",  "quantity": 5, "unitPriceCents": 1000,  "subtotalCents": 5000  }
    ],
    "payment": { "status": "SUCCESS" },
    "createdAt": "2026-12-13T10:52:00.000Z"
  }
}
```

Response 200 (idempotent replay): same body as the original booking.

Error codes:

| HTTP | `error.code` | When |
|---|---|---|
| 400 | `VALIDATION_ERROR` | Zod rejected the body. `details` carries field errors. |
| 404 | `TICKET_TIER_NOT_FOUND` | A referenced tier does not exist. |
| 409 | `IDEMPOTENCY_CONFLICT` | Same key, different payload. |
| 409 | `INSUFFICIENT_INVENTORY` | At least one tier is short. `details.shortages: [{ ticketTierId, requested, available }]`. |
| 422 | `PAYMENT_FAILED` | Reservation succeeded, payment sim failed. Booking is FAILED, inventory restored. `details.booking` is the full booking view. |
| 429 | `RATE_LIMITED` | Too many requests. |
| 500 | `INTERNAL_ERROR` | Unexpected. |

### `GET /api/bookings/:id`

Returns the full booking, including items and the latest payment attempt.

### `GET /api/bookings/:id/status`

Compact status endpoint (polling-friendly):

```json
{ "data": { "id": "...", "status": "CONFIRMED", "updatedAt": "..." } }
```

Error: 404 `BOOKING_NOT_FOUND`.

## Error-handling rules

- Validation errors (Zod) never reach the business layer. They are caught in middleware.
- Domain errors are explicit classes (`InsufficientInventoryError`, `IdempotencyConflictError`, `PaymentDeclinedError`, `NotFoundError`). The central error middleware maps class to HTTP status and response envelope.
- Unknown errors return 500 with `code: INTERNAL_ERROR` and a stable request id. The log carries the stack.

## Rate limiting

In-memory sliding window via `express-rate-limit`. Configurable cap (default 60/min per IP on `POST /api/bookings`). Not a production solution. In production this moves to the edge (CloudFront or Cloudflare) or a shared Redis-backed store. Enough to demonstrate the hook and prevent a laptop from DOSing itself during local testing.

## Open design points

- **Reservation TTL exposure.** Internally bookings carry `expires_at`. The API does not surface it because payment is finalized inline. If payment moved async, we would expose TTL so the UI could show a countdown.
- **Admin and event management.** Out of scope.
- **SSE or websockets for live availability.** Nice to have.
