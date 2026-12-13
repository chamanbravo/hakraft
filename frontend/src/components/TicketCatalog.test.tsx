import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { listAvailability, createBooking, MockApiRequestError } = vi.hoisted(() => {
  class MockApiRequestErrorImpl extends Error {
    readonly status: number;
    readonly code: string;
    readonly details?: Record<string, unknown>;
    constructor(
      status: number,
      code: string,
      message: string,
      details?: Record<string, unknown>,
    ) {
      super(message);
      this.name = 'ApiRequestError';
      this.status = status;
      this.code = code;
      if (details) this.details = details;
    }
  }
  return {
    listAvailability: vi.fn(),
    createBooking: vi.fn(),
    MockApiRequestError: MockApiRequestErrorImpl,
  };
});

vi.mock('../api/client', () => ({
  api: {
    listTickets: vi.fn(),
    listAvailability: () => listAvailability(),
    createBooking: (body: unknown) => createBooking(body),
    getBooking: vi.fn(),
  },
  ApiRequestError: MockApiRequestError,
}));

vi.mock('../lib/identity', () => ({
  getOrCreateUserId: () => 'test_user',
  newIdempotencyKey: () => 'test_key',
}));

import { TicketCatalog } from './TicketCatalog';

const VIP = { ticketTierId: 1, name: 'VIP', priceCents: 10_000, availableQuantity: 50 };
const FRONT = { ticketTierId: 2, name: 'FRONT_ROW', priceCents: 5_000, availableQuantity: 200 };
const GA = { ticketTierId: 3, name: 'GA', priceCents: 1_000, availableQuantity: 1_000 };

function renderWithClient(ui: ReactNode): void {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
}

beforeEach(() => {
  listAvailability.mockReset();
  createBooking.mockReset();
  listAvailability.mockResolvedValue([VIP, FRONT, GA]);
});

afterEach(() => {
  vi.clearAllMocks();
});

describe('TicketCatalog — book button disabled when nothing is selected', () => {
  it('shows "Add tickets to continue" and disables the button until a tier has qty > 0', async () => {
    renderWithClient(<TicketCatalog />);
    const button = await screen.findByRole('button', { name: /add tickets to continue/i });
    expect(button).toBeDisabled();

    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /add one front row/i }));

    const live = await screen.findByRole('button', { name: /book 1 ticket · \$50\.00/i });
    expect(live).toBeEnabled();
  });
});

describe('TicketCatalog — failed-payment alert', () => {
  it('shows the failure message after PAYMENT_FAILED and clears it on quantity change', async () => {
    createBooking.mockRejectedValueOnce(
      new MockApiRequestError(422, 'PAYMENT_FAILED', 'Payment was declined.'),
    );
    const user = userEvent.setup();
    renderWithClient(<TicketCatalog />);

    await user.click(await screen.findByRole('button', { name: /add one vip/i }));
    await user.click(screen.getByRole('button', { name: /book 1 ticket · \$100\.00/i }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/payment didn't go through/i);

    await user.click(screen.getByRole('button', { name: /add one vip/i }));
    await waitFor(() => {
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });
  });
});

describe('TicketCatalog — confirmation state', () => {
  it('renders "You\'re going" + booking id + item summary + total after success', async () => {
    createBooking.mockResolvedValueOnce({
      id: 'booking_abc_123',
      userId: 'test_user',
      status: 'CONFIRMED',
      totalCents: 15_000,
      currency: 'USD',
      items: [
        {
          ticketTierId: 2,
          name: 'FRONT_ROW',
          quantity: 2,
          unitPriceCents: 5_000,
          subtotalCents: 10_000,
        },
        {
          ticketTierId: 3,
          name: 'GA',
          quantity: 5,
          unitPriceCents: 1_000,
          subtotalCents: 5_000,
        },
      ],
      payment: { status: 'SUCCESS' },
      createdAt: '2026-12-13T00:00:00.000Z',
      updatedAt: '2026-12-13T00:00:00.000Z',
    });
    const user = userEvent.setup();
    renderWithClient(<TicketCatalog />);

    await user.click(await screen.findByRole('button', { name: /add one front row/i }));
    await user.click(screen.getByRole('button', { name: /add one front row/i }));
    for (let i = 0; i < 5; i += 1) {
      // eslint-disable-next-line no-await-in-loop
      await user.click(screen.getByRole('button', { name: /add one general admission/i }));
    }

    await user.click(screen.getByRole('button', { name: /book 7 tickets · \$150\.00/i }));

    expect(await screen.findByRole('heading', { name: /you're going/i })).toBeInTheDocument();
    expect(screen.getByText(/booking_abc_123/)).toBeInTheDocument();
    expect(screen.getByText(/2 × Front Row/)).toBeInTheDocument();
    expect(screen.getByText(/5 × General Admission/)).toBeInTheDocument();
    expect(screen.getByText(/\$150\.00/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /book more tickets/i })).toBeInTheDocument();
  });
});
