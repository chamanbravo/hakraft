import type { BookingStatus } from '../../db/schema/index.ts';
import type { PaymentOutcomeRequest } from '../payments/payment.adapter.ts';

export interface CreateBookingRequestItem {
  ticketTierId: number;
  quantity: number;
}

export interface CreateBookingRequest {
  userId: string;
  idempotencyKey: string;
  items: CreateBookingRequestItem[];
  payment?: { outcome?: PaymentOutcomeRequest };
}

export interface BookingItemView {
  ticketTierId: number;
  name: string;
  quantity: number;
  unitPriceCents: number;
  subtotalCents: number;
}

export interface BookingView {
  id: string;
  userId: string;
  status: BookingStatus;
  totalCents: number;
  currency: string;
  items: BookingItemView[];
  payment?: { status: 'SUCCESS' | 'FAILED'; reason?: string } | undefined;
  createdAt: string;
  updatedAt: string;
}
