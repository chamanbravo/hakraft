import { and, asc, eq, inArray, lte, sql } from 'drizzle-orm';
import type { AppDatabase } from '../../db/index.ts';
import {
  bookingItems,
  bookings,
  inventory,
  paymentAttempts,
  ticketTiers,
  type BookingStatus,
} from '../../db/schema/index.ts';
import {
  IdempotencyConflictError,
  InsufficientInventoryError,
  NotFoundError,
  PaymentDeclinedError,
} from '../../shared/errors.ts';
import type { InventoryShortage } from '../../shared/errors.ts';
import type { Logger } from '../../shared/logger.ts';
import type {
  PaymentChargeResult,
  SimulatedPaymentAdapter,
} from '../payments/payment.adapter.ts';
import { computeRequestFingerprint } from './booking.fingerprint.ts';
import type {
  BookingItemView,
  BookingView,
  CreateBookingRequest,
} from './booking.types.ts';

export interface BookingServiceDeps {
  db: AppDatabase;
  payments: SimulatedPaymentAdapter;
  logger: Logger;
  reservationTtlSeconds: number;
}

interface CreateBookingOutcome {
  booking: BookingView;
  isReplay: boolean;
}

const PG_UNIQUE_VIOLATION = '23505';
const PG_CHECK_VIOLATION = '23514';

export class BookingService {
  constructor(private readonly deps: BookingServiceDeps) {}

  async createBooking(request: CreateBookingRequest): Promise<CreateBookingOutcome> {
    const fingerprint = computeRequestFingerprint(request);

    const existing = await this.findByIdempotency(request.userId, request.idempotencyKey);
    if (existing) {
      if (existing.requestFingerprint !== fingerprint) {
        throw new IdempotencyConflictError();
      }
      const view = await this.loadBookingView(existing.id);
      return { booking: view, isReplay: true };
    }

    const reservedBookingId = await this.reserveInventory(request, fingerprint);

    // Payment happens after the reservation commits — no row locks are held
    // while we wait on the (simulated) external call.
    let paymentResult: PaymentChargeResult;
    try {
      paymentResult = await this.deps.payments.charge({
        bookingId: reservedBookingId,
        amountCents: await this.getBookingTotal(reservedBookingId),
        ...(request.payment?.outcome !== undefined && {
          requestedOutcome: request.payment.outcome,
        }),
      });
    } catch (err) {
      this.deps.logger.error({ err, bookingId: reservedBookingId }, 'payment adapter threw');
      paymentResult = { status: 'FAILED', reason: 'Payment adapter error.' };
    }

    if (paymentResult.status === 'SUCCESS') {
      await this.finalizeConfirmed(reservedBookingId);
      const view = await this.loadBookingView(reservedBookingId);
      return { booking: view, isReplay: false };
    }

    await this.finalizeFailed(reservedBookingId, paymentResult.reason);
    const view = await this.loadBookingView(reservedBookingId);
    throw new PaymentDeclinedError(paymentResult.reason, view as unknown as Record<string, unknown>);
  }

  async getBooking(id: string): Promise<BookingView> {
    return this.loadBookingView(id);
  }

  async getBookingStatus(
    id: string,
  ): Promise<{ id: string; status: BookingStatus; updatedAt: string }> {
    const [row] = await this.deps.db
      .select({ id: bookings.id, status: bookings.status, updatedAt: bookings.updatedAt })
      .from(bookings)
      .where(eq(bookings.id, id))
      .limit(1);
    if (!row) throw new NotFoundError('BOOKING_NOT_FOUND', 'Booking not found.');
    return { id: row.id, status: row.status, updatedAt: row.updatedAt.toISOString() };
  }

  // Safe to call from multiple processes — state-guarded UPDATE makes
  // inventory release at-most-once per booking.
  async sweepExpired(now: Date = new Date()): Promise<{ swept: number }> {
    const candidates = await this.deps.db
      .select({ id: bookings.id })
      .from(bookings)
      .where(and(eq(bookings.status, 'PENDING'), lte(bookings.expiresAt, now)));

    let swept = 0;
    for (const { id } of candidates) {
      const released = await this.releaseInventoryIfPending(id, 'EXPIRED');
      if (released) swept += 1;
    }
    return { swept };
  }

  private async findByIdempotency(userId: string, key: string) {
    const [row] = await this.deps.db
      .select()
      .from(bookings)
      .where(and(eq(bookings.userId, userId), eq(bookings.idempotencyKey, key)))
      .limit(1);
    return row;
  }

  private async getBookingTotal(id: string): Promise<number> {
    const [row] = await this.deps.db
      .select({ totalCents: bookings.totalCents })
      .from(bookings)
      .where(eq(bookings.id, id))
      .limit(1);
    if (!row) throw new NotFoundError('BOOKING_NOT_FOUND', 'Booking not found.');
    return row.totalCents;
  }

  // Returns the committed booking id. On a concurrent duplicate with matching
  // fingerprint, returns the winner's id so the caller resumes with it; with
  // a mismatched fingerprint, throws IdempotencyConflictError.
  private async reserveInventory(
    request: CreateBookingRequest,
    fingerprint: string,
  ): Promise<string> {
    const sortedTierIds = [...new Set(request.items.map((i) => i.ticketTierId))].sort(
      (a, b) => a - b,
    );
    const quantityByTier = new Map<number, number>();
    for (const item of request.items) {
      quantityByTier.set(item.ticketTierId, item.quantity);
    }

    try {
      return await this.deps.db.transaction(async (tx) => {
        // Lock inventory rows in ascending ticket_tier_id order so concurrent
        // multi-tier reservations acquire locks in the same sequence — no
        // AB/BA deadlocks.
        const lockedRows = await tx
          .select({
            ticketTierId: inventory.ticketTierId,
            available: inventory.availableQuantity,
            name: ticketTiers.name,
            priceCents: ticketTiers.priceCents,
          })
          .from(inventory)
          .innerJoin(ticketTiers, eq(ticketTiers.id, inventory.ticketTierId))
          .where(inArray(inventory.ticketTierId, sortedTierIds))
          .orderBy(asc(inventory.ticketTierId))
          .for('update');

        if (lockedRows.length !== sortedTierIds.length) {
          const found = new Set(lockedRows.map((r) => r.ticketTierId));
          const missing = sortedTierIds.filter((id) => !found.has(id));
          throw new NotFoundError(
            'TICKET_TIER_NOT_FOUND',
            `Unknown ticket tier(s): ${missing.join(', ')}`,
          );
        }

        const shortages: InventoryShortage[] = [];
        for (const row of lockedRows) {
          const requested = quantityByTier.get(row.ticketTierId) ?? 0;
          if (row.available < requested) {
            shortages.push({
              ticketTierId: row.ticketTierId,
              requested,
              available: row.available,
            });
          }
        }
        if (shortages.length > 0) {
          throw new InsufficientInventoryError(shortages);
        }

        // Totals come from DB prices, not the request body.
        let totalCents = 0;
        const itemRows = lockedRows.map((row) => {
          const quantity = quantityByTier.get(row.ticketTierId) ?? 0;
          const subtotalCents = row.priceCents * quantity;
          totalCents += subtotalCents;
          return {
            ticketTierId: row.ticketTierId,
            quantity,
            unitPriceCents: row.priceCents,
            subtotalCents,
          };
        });

        // A concurrent duplicate may beat us to the insert; UNIQUE (user_id,
        // idempotency_key) raises 23505 and the outer catch resolves it.
        const expiresAt = new Date(Date.now() + this.deps.reservationTtlSeconds * 1000);
        const [created] = await tx
          .insert(bookings)
          .values({
            userId: request.userId,
            status: 'PENDING',
            totalCents,
            currency: 'USD',
            idempotencyKey: request.idempotencyKey,
            requestFingerprint: fingerprint,
            expiresAt,
          })
          .returning({ id: bookings.id });
        if (!created) throw new Error('Insert into bookings returned no row.');

        await tx.insert(bookingItems).values(
          itemRows.map((row) => ({ bookingId: created.id, ...row })),
        );

        // CHECK (available_quantity >= 0) is the final overbooking guard.
        // If the shortages pass above missed a short tier, this UPDATE raises
        // 23514 and aborts the whole transaction.
        for (const row of lockedRows) {
          const qty = quantityByTier.get(row.ticketTierId) ?? 0;
          await tx
            .update(inventory)
            .set({
              availableQuantity: sql`${inventory.availableQuantity} - ${qty}`,
              updatedAt: sql`now()`,
            })
            .where(eq(inventory.ticketTierId, row.ticketTierId));
        }

        return created.id;
      });
    } catch (err) {
      const pgErr = err as { code?: string };
      if (pgErr.code === PG_UNIQUE_VIOLATION) {
        const winner = await this.findByIdempotency(request.userId, request.idempotencyKey);
        if (!winner) throw err;
        if (winner.requestFingerprint !== fingerprint) {
          throw new IdempotencyConflictError();
        }
        return winner.id;
      }
      if (pgErr.code === PG_CHECK_VIOLATION) {
        // The DB safety net fired because the service-level shortages pass
        // missed something. That's a bug; log loudly and let it surface as 500.
        this.deps.logger.error({ err }, 'inventory CHECK fired — service logic missed a shortage');
      }
      throw err;
    }
  }

  private async finalizeConfirmed(bookingId: string): Promise<void> {
    await this.deps.db.transaction(async (tx) => {
      const result = await tx
        .update(bookings)
        .set({ status: 'CONFIRMED', updatedAt: sql`now()` })
        .where(and(eq(bookings.id, bookingId), eq(bookings.status, 'PENDING')))
        .returning({ id: bookings.id, total: bookings.totalCents });
      // 0 rows → someone else finalized this booking (expiry sweeper raced); noop.
      if (result.length === 0) return;
      const row = result[0];
      if (!row) return;
      await tx.insert(paymentAttempts).values({
        bookingId,
        status: 'SUCCESS',
        amountCents: row.total,
      });
    });
  }

  private async finalizeFailed(bookingId: string, reason: string): Promise<void> {
    await this.releaseInventoryIfPending(bookingId, 'FAILED', reason);
  }

  // The WHERE status = 'PENDING' guard makes this at-most-once regardless of
  // how many callers run it concurrently.
  private async releaseInventoryIfPending(
    bookingId: string,
    terminalStatus: 'FAILED' | 'EXPIRED',
    failureReason?: string,
  ): Promise<boolean> {
    return this.deps.db.transaction(async (tx) => {
      const updated = await tx
        .update(bookings)
        .set({ status: terminalStatus, updatedAt: sql`now()` })
        .where(and(eq(bookings.id, bookingId), eq(bookings.status, 'PENDING')))
        .returning({ id: bookings.id, total: bookings.totalCents });
      if (updated.length === 0) return false;

      const items = await tx
        .select({ ticketTierId: bookingItems.ticketTierId, quantity: bookingItems.quantity })
        .from(bookingItems)
        .where(eq(bookingItems.bookingId, bookingId))
        .orderBy(asc(bookingItems.ticketTierId));

      const tierIds = items.map((i) => i.ticketTierId);
      if (tierIds.length > 0) {
        await tx
          .select({ ticketTierId: inventory.ticketTierId })
          .from(inventory)
          .where(inArray(inventory.ticketTierId, tierIds))
          .orderBy(asc(inventory.ticketTierId))
          .for('update');

        for (const item of items) {
          await tx
            .update(inventory)
            .set({
              availableQuantity: sql`${inventory.availableQuantity} + ${item.quantity}`,
              updatedAt: sql`now()`,
            })
            .where(eq(inventory.ticketTierId, item.ticketTierId));
        }
      }

      if (terminalStatus === 'FAILED') {
        const [row] = updated;
        if (row) {
          await tx.insert(paymentAttempts).values({
            bookingId,
            status: 'FAILED',
            amountCents: row.total,
            failureReason: failureReason ?? 'Unknown.',
          });
        }
      }
      return true;
    });
  }

  private async loadBookingView(id: string): Promise<BookingView> {
    const [bookingRow] = await this.deps.db
      .select()
      .from(bookings)
      .where(eq(bookings.id, id))
      .limit(1);
    if (!bookingRow) throw new NotFoundError('BOOKING_NOT_FOUND', 'Booking not found.');

    const itemRows = await this.deps.db
      .select({
        ticketTierId: bookingItems.ticketTierId,
        name: ticketTiers.name,
        quantity: bookingItems.quantity,
        unitPriceCents: bookingItems.unitPriceCents,
        subtotalCents: bookingItems.subtotalCents,
      })
      .from(bookingItems)
      .innerJoin(ticketTiers, eq(ticketTiers.id, bookingItems.ticketTierId))
      .where(eq(bookingItems.bookingId, id))
      .orderBy(asc(bookingItems.ticketTierId));

    const [latestPayment] = await this.deps.db
      .select({
        status: paymentAttempts.status,
        reason: paymentAttempts.failureReason,
      })
      .from(paymentAttempts)
      .where(eq(paymentAttempts.bookingId, id))
      .orderBy(sql`${paymentAttempts.createdAt} DESC`)
      .limit(1);

    const items: BookingItemView[] = itemRows.map((row) => ({
      ticketTierId: row.ticketTierId,
      name: row.name,
      quantity: row.quantity,
      unitPriceCents: row.unitPriceCents,
      subtotalCents: row.subtotalCents,
    }));

    const view: BookingView = {
      id: bookingRow.id,
      userId: bookingRow.userId,
      status: bookingRow.status,
      totalCents: bookingRow.totalCents,
      currency: bookingRow.currency,
      items,
      createdAt: bookingRow.createdAt.toISOString(),
      updatedAt: bookingRow.updatedAt.toISOString(),
    };
    if (latestPayment) {
      view.payment =
        latestPayment.status === 'SUCCESS'
          ? { status: 'SUCCESS' }
          : { status: 'FAILED', reason: latestPayment.reason ?? 'Unknown.' };
    }
    return view;
  }
}
