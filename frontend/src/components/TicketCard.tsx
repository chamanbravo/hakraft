import type { AvailabilityRow } from '../api/types';
import { tierDisplayName } from '../lib/format';
import { QuantitySelector } from './QuantitySelector';

export const MAX_PER_TIER = 10;
const SELLING_FAST_THRESHOLD = 50;

interface TicketCardProps {
  row: AvailabilityRow;
  quantity: number;
  disabled?: boolean;
  onQuantityChange: (next: number) => void;
}

export function TicketCard({
  row,
  quantity,
  disabled = false,
  onQuantityChange,
}: TicketCardProps): JSX.Element {
  const soldOut = row.availableQuantity === 0;
  const sellingFast = !soldOut && row.availableQuantity <= SELLING_FAST_THRESHOLD;
  const label = tierDisplayName(row.name);
  const cap = Math.min(MAX_PER_TIER, row.availableQuantity);
  const priceDisplay = `$${Math.round(row.priceCents / 100)}`;

  return (
    <article className="rounded-card border border-cardBorder bg-card p-6">
      <div className="flex flex-wrap items-center gap-5">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-3">
            <h3 className="text-[20px] font-semibold text-ink">{label}</h3>
            {soldOut && <StatusTag variant="muted">Sold out</StatusTag>}
            {sellingFast && <StatusTag variant="hot">Selling fast</StatusTag>}
          </div>
          <p className="mt-1 text-[15px] text-muted">
            {soldOut
              ? 'None left for this show'
              : `${row.availableQuantity.toLocaleString('en-US')} left`}
          </p>
        </div>
        <div className="text-right">
          <p className="font-heading text-[26px] font-semibold leading-none text-ink">
            {priceDisplay}
          </p>
          <p className="mt-1 text-[13px] text-muted">per ticket</p>
        </div>
        <div>
          <QuantitySelector
            value={quantity}
            min={0}
            max={cap}
            onChange={onQuantityChange}
            disabled={disabled || soldOut}
            tierLabel={label}
          />
        </div>
      </div>
    </article>
  );
}

function StatusTag({
  variant,
  children,
}: {
  variant: 'muted' | 'hot';
  children: React.ReactNode;
}): JSX.Element {
  const className =
    variant === 'muted' ? 'bg-tagMutedBg text-muted' : 'bg-tagHotBg text-tagHotText';
  return (
    <span
      className={[
        'inline-flex items-center rounded-full px-[10px] py-[3px] text-[12px] font-semibold uppercase tracking-tagwide',
        className,
      ].join(' ')}
    >
      {children}
    </span>
  );
}
