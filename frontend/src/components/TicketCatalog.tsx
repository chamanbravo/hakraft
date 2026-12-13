import { useMemo, useRef, useState } from 'react';
import { useAvailability, useCreateBooking } from '../api/queries';
import { ApiRequestError } from '../api/client';
import type { BookingView } from '../api/types';
import { formatUsd } from '../lib/format';
import { getOrCreateUserId, newIdempotencyKey } from '../lib/identity';
import { BookingConfirmation } from './BookingConfirmation';
import { BookingSummary, buildSummary } from './BookingSummary';
import { EmptyState } from './EmptyState';
import { ErrorState } from './ErrorState';
import { LoadingState } from './LoadingState';
import { SegmentedControl } from './SegmentedControl';
import { TicketCard } from './TicketCard';
import { SpinnerIcon, WarningIcon } from './icons';

type PaymentOutcome = 'success' | 'failure';

const PAYMENT_OPTIONS = [
  { value: 'success' as const, label: 'Succeeds' },
  { value: 'failure' as const, label: 'Fails' },
];

export function TicketCatalog(): JSX.Element {
  const availabilityQuery = useAvailability();
  const createBooking = useCreateBooking();
  const [quantities, setQuantities] = useState<Record<number, number>>({});
  const [confirmed, setConfirmed] = useState<BookingView | null>(null);
  const [paymentOutcome, setPaymentOutcome] = useState<PaymentOutcome>('success');
  const [soldOutNotice, setSoldOutNotice] = useState<string | null>(null);

  // Key sticks across retries of one checkout; rotates on success or reset.
  const idempotencyKeyRef = useRef<string>(newIdempotencyKey());

  const summary = useMemo(() => {
    const rows = availabilityQuery.data ?? [];
    return buildSummary(rows, quantities);
  }, [availabilityQuery.data, quantities]);

  if (availabilityQuery.isPending) {
    return <LoadingState label="Loading tickets…" />;
  }
  if (availabilityQuery.isError) {
    return (
      <ErrorState
        message={availabilityQuery.error.message}
        onRetry={() => void availabilityQuery.refetch()}
      />
    );
  }

  const rows = availabilityQuery.data;
  if (rows.length === 0) {
    return <EmptyState title="No tickets on sale" message="Check back later." />;
  }

  const totalQuantity = summary.lines.reduce((acc, line) => acc + line.quantity, 0);
  const hasSelection = totalQuantity > 0;
  const bookingInFlight = createBooking.isPending;

  const handleQuantityChange = (ticketTierId: number, next: number): void => {
    setQuantities((prev) => ({ ...prev, [ticketTierId]: next }));
    if (createBooking.isError) createBooking.reset();
    if (soldOutNotice) setSoldOutNotice(null);
  };

  const handleSubmit = (): void => {
    if (!hasSelection) return;
    createBooking.mutate(
      {
        userId: getOrCreateUserId(),
        idempotencyKey: idempotencyKeyRef.current,
        items: summary.lines.map((line) => ({
          ticketTierId: line.ticketTierId,
          quantity: line.quantity,
        })),
        payment: { outcome: paymentOutcome },
      },
      {
        onSuccess: (booking) => {
          setConfirmed(booking);
          idempotencyKeyRef.current = newIdempotencyKey();
        },
        onError: (err) => {
          if (err.code === 'INSUFFICIENT_INVENTORY') {
            setSoldOutNotice(
              'Some tickets sold out while you were choosing. Availability has been updated.',
            );
            void availabilityQuery.refetch();
            // A shortage is a new intent, not a retry of the same one.
            idempotencyKeyRef.current = newIdempotencyKey();
          }
        },
      },
    );
  };

  const submitLabel = hasSelection
    ? `Book ${totalQuantity} ticket${totalQuantity === 1 ? '' : 's'} · ${formatUsd(summary.totalCents)}`
    : 'Add tickets to continue';

  const submitDisabled = !hasSelection || bookingInFlight;

  return (
    <div className="flex flex-wrap gap-8">
      <section
        aria-labelledby="catalog-heading"
        className="space-y-5"
        style={{ flex: '999 1 560px' }}
      >
        <header className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
          <h2 id="catalog-heading" className="font-heading text-[26px] font-semibold text-ink">
            Choose tickets
          </h2>
          <p className="text-[14px] text-muted">
            Up to 10 per tier · Availability updates after each booking
          </p>
        </header>
        <div className="space-y-4">
          {rows.map((row) => (
            <TicketCard
              key={row.ticketTierId}
              row={row}
              quantity={quantities[row.ticketTierId] ?? 0}
              disabled={bookingInFlight}
              onQuantityChange={(next) => handleQuantityChange(row.ticketTierId, next)}
            />
          ))}
        </div>
      </section>

      <aside
        aria-labelledby="order-heading"
        className="lg:sticky lg:top-6 lg:self-start"
        style={{ flex: '1 1 340px' }}
      >
        <div className="space-y-5 rounded-panel bg-card p-7">
          {confirmed ? (
            <BookingConfirmation
              booking={confirmed}
              onStartOver={() => {
                setConfirmed(null);
                setQuantities({});
                setSoldOutNotice(null);
                createBooking.reset();
                idempotencyKeyRef.current = newIdempotencyKey();
              }}
            />
          ) : (
            <>
              <h2 id="order-heading" className="font-heading text-[22px] font-semibold text-ink">
                Your order
              </h2>
              <BookingSummary lines={summary.lines} totalCents={summary.totalCents} />
              <SegmentedControl
                name="payment-outcome"
                legend="Demo payment outcome"
                value={paymentOutcome}
                options={PAYMENT_OPTIONS}
                onChange={setPaymentOutcome}
                disabled={bookingInFlight}
              />
              {soldOutNotice && <SoldOutNotice message={soldOutNotice} />}
              {createBooking.isError && !soldOutNotice && (
                <BookingErrorNotice error={createBooking.error} />
              )}
              <div>
                <button
                  type="button"
                  onClick={handleSubmit}
                  disabled={submitDisabled}
                  className={[
                    'flex h-14 w-full items-center justify-center gap-2 rounded-button text-[17px] font-semibold text-white transition-colors',
                    'bg-accent hover:bg-[#3730A3]',
                    'disabled:cursor-not-allowed disabled:bg-disabledText disabled:text-white/70',
                  ].join(' ')}
                >
                  {bookingInFlight && <SpinnerIcon size={20} />}
                  {bookingInFlight ? 'Booking…' : submitLabel}
                </button>
                <p className="mt-3 text-center text-[13px] text-muted">
                  Payments are simulated. No card needed.
                </p>
              </div>
            </>
          )}
        </div>
      </aside>
    </div>
  );
}

function SoldOutNotice({ message }: { message: string }): JSX.Element {
  return (
    <div
      role="alert"
      className="flex items-start gap-3 rounded-control border border-alertBorder bg-alertBg p-3 text-[14px] text-alertText"
    >
      <WarningIcon size={18} />
      <span>{message}</span>
    </div>
  );
}

function BookingErrorNotice({ error }: { error: ApiRequestError }): JSX.Element {
  if (error.code === 'PAYMENT_FAILED') {
    return (
      <div
        role="alert"
        className="rounded-control border border-alertBorder bg-alertBg p-3 text-[14px] text-alertText"
      >
        Payment didn't go through, so your tickets were released. Nothing was charged. Try again.
      </div>
    );
  }
  if (error.code === 'RATE_LIMITED') {
    return (
      <div
        role="alert"
        className="rounded-control border border-alertBorder bg-alertBg p-3 text-[14px] text-alertText"
      >
        Too many requests — give it a moment and try again.
      </div>
    );
  }
  if (error.code === 'IDEMPOTENCY_CONFLICT') {
    return (
      <div
        role="alert"
        className="rounded-control border border-alertBorder bg-alertBg p-3 text-[14px] text-alertText"
      >
        Request conflict. Start a new order to try again.
      </div>
    );
  }
  return (
    <div
      role="alert"
      className="rounded-control border border-alertBorder bg-alertBg p-3 text-[14px] text-alertText"
    >
      {error.message}
    </div>
  );
}
