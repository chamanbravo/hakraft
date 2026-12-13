import type { AvailabilityRow } from '../api/types';
import { formatUsd, tierDisplayName } from '../lib/format';

export interface SummaryLine {
  ticketTierId: number;
  name: string;
  quantity: number;
  unitPriceCents: number;
  subtotalCents: number;
}

export function buildSummary(
  availability: AvailabilityRow[],
  quantities: Record<number, number>,
): { lines: SummaryLine[]; totalCents: number } {
  const lines: SummaryLine[] = [];
  let totalCents = 0;
  for (const row of availability) {
    const qty = quantities[row.ticketTierId] ?? 0;
    if (qty <= 0) continue;
    const subtotal = qty * row.priceCents;
    lines.push({
      ticketTierId: row.ticketTierId,
      name: row.name,
      quantity: qty,
      unitPriceCents: row.priceCents,
      subtotalCents: subtotal,
    });
    totalCents += subtotal;
  }
  return { lines, totalCents };
}

interface BookingSummaryProps {
  lines: SummaryLine[];
  totalCents: number;
}

export function BookingSummary({ lines, totalCents }: BookingSummaryProps): JSX.Element {
  if (lines.length === 0) {
    return (
      <div className="rounded-control border border-dashed border-controlBorder bg-card p-5 text-center text-sm text-muted">
        No tickets yet. Use + on a tier to add some.
      </div>
    );
  }
  return (
    <div className="space-y-3">
      <ul className="space-y-2">
        {lines.map((line) => (
          <li key={line.ticketTierId} className="flex items-baseline justify-between text-[15px]">
            <span className="text-ink">
              {line.quantity} × {tierDisplayName(line.name)}
            </span>
            <span className="font-medium text-ink tabular-nums">
              {formatUsd(line.subtotalCents)}
            </span>
          </li>
        ))}
      </ul>
      <hr className="border-t border-cardBorder" />
      <div className="flex items-baseline justify-between">
        <span className="text-[15px] font-medium text-ink">Total</span>
        <span className="font-heading text-[30px] font-bold text-ink tabular-nums">
          {formatUsd(totalCents)}
        </span>
      </div>
    </div>
  );
}
