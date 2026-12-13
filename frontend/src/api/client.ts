import type {
  ApiError,
  AvailabilityRow,
  BookingView,
  CreateBookingRequest,
  TicketTier,
} from './types';

export class ApiRequestError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: Record<string, unknown>;
  readonly requestId?: string;

  constructor(status: number, payload: ApiError) {
    super(payload.message);
    this.name = 'ApiRequestError';
    this.status = status;
    this.code = payload.code;
    if (payload.details) this.details = payload.details;
    if (payload.requestId) this.requestId = payload.requestId;
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(path, {
    ...init,
    headers: {
      Accept: 'application/json',
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      ...init.headers,
    },
  });
  const bodyText = await res.text();
  const body: unknown = bodyText.length > 0 ? JSON.parse(bodyText) : undefined;

  if (!res.ok) {
    const errBody = (body as { error?: ApiError } | undefined)?.error;
    if (errBody) throw new ApiRequestError(res.status, errBody);
    throw new ApiRequestError(res.status, {
      code: 'INTERNAL_ERROR',
      message: `Request failed with status ${res.status}.`,
    });
  }

  const data = (body as { data?: T } | undefined)?.data;
  if (data === undefined) {
    throw new ApiRequestError(500, {
      code: 'INTERNAL_ERROR',
      message: 'Response missing data envelope.',
    });
  }
  return data;
}

export const api = {
  listTickets: (): Promise<TicketTier[]> => request('/api/tickets'),
  listAvailability: (): Promise<AvailabilityRow[]> => request('/api/tickets/availability'),
  createBooking: (body: CreateBookingRequest): Promise<BookingView> =>
    request('/api/bookings', { method: 'POST', body: JSON.stringify(body) }),
  getBooking: (id: string): Promise<BookingView> => request(`/api/bookings/${id}`),
};
