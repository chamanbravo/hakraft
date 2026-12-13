import type { BookingView } from '../api/types';
import { formatUsd, tierDisplayName } from '../lib/format';
import { CheckIcon } from './icons';

interface BookingConfirmationProps {
  booking: BookingView;
  onStartOver: () => void;
}

export function BookingConfirmation({
  booking,
  onStartOver,
}: BookingConfirmationProps): JSX.Element {
  const itemsSummary = booking.items
    .map((it) => `${it.quantity} × ${tierDisplayName(it.name)}`)
    .join(', ');

  return (
    <section aria-live="polite" className="space-y-5">
      <div className="flex justify-center">
        <span
          aria-hidden="true"
          className="flex h-16 w-16 items-center justify-center rounded-full bg-okBg text-okText"
        >
          <CheckIcon size={28} />
        </span>
      </div>
      <h2 className="text-center font-heading text-[24px] font-semibold text-ink">
        You're going
      </h2>
      <p className="text-center text-[15px] leading-6 text-muted">
        Booking <span className="font-mono text-ink">{booking.id}</span> is confirmed.{' '}
        <span className="text-ink">{itemsSummary}</span> for{' '}
        <span className="font-semibold text-ink">{formatUsd(booking.totalCents)}</span>.
      </p>
      <button
        type="button"
        onClick={onStartOver}
        className="w-full rounded-button border border-controlBorder bg-white py-3 text-[15px] font-medium text-ink hover:bg-tagMutedBg"
      >
        Book more tickets
      </button>
    </section>
  );
}
