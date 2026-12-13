export interface TicketTier {
  id: number;
  name: string;
  priceCents: number;
}

export interface AvailabilityRow {
  ticketTierId: number;
  name: string;
  priceCents: number;
  availableQuantity: number;
}

export type BookingStatus = 'PENDING' | 'CONFIRMED' | 'FAILED' | 'EXPIRED';

export interface BookingItemView {
  ticketTierId: number;
  name: string;
  quantity: number;
  unitPriceCents: number;
  subtotalCents: number;
}

export interface PaymentView {
  status: 'SUCCESS' | 'FAILED';
  reason?: string;
}

export interface BookingView {
  id: string;
  userId: string;
  status: BookingStatus;
  totalCents: number;
  currency: string;
  items: BookingItemView[];
  payment?: PaymentView;
  createdAt: string;
  updatedAt: string;
}

export interface CreateBookingRequest {
  userId: string;
  idempotencyKey: string;
  items: Array<{ ticketTierId: number; quantity: number }>;
  payment?: { outcome: 'success' | 'failure' | 'random' };
}

export interface InventoryShortage {
  ticketTierId: number;
  requested: number;
  available: number;
}

export type ApiErrorCode =
  | 'VALIDATION_ERROR'
  | 'TICKET_TIER_NOT_FOUND'
  | 'IDEMPOTENCY_CONFLICT'
  | 'INSUFFICIENT_INVENTORY'
  | 'PAYMENT_FAILED'
  | 'RATE_LIMITED'
  | 'NOT_FOUND'
  | 'INTERNAL_ERROR'
  | 'BOOKING_NOT_FOUND'
  | string;

export interface ApiError {
  code: ApiErrorCode;
  message: string;
  details?: Record<string, unknown>;
  requestId?: string;
}
