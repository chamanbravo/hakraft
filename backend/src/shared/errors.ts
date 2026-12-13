export type ErrorDetails = Record<string, unknown>;

export class AppError extends Error {
  readonly code: string;
  readonly httpStatus: number;
  readonly details?: ErrorDetails | undefined;

  constructor(code: string, httpStatus: number, message: string, details?: ErrorDetails) {
    super(message);
    this.name = new.target.name;
    this.code = code;
    this.httpStatus = httpStatus;
    this.details = details;
  }
}

export class ValidationError extends AppError {
  constructor(details: ErrorDetails, message = 'Request validation failed.') {
    super('VALIDATION_ERROR', 400, message, details);
  }
}

export class NotFoundError extends AppError {
  constructor(code: string, message: string) {
    super(code, 404, message);
  }
}

export class RateLimitError extends AppError {
  constructor() {
    super('RATE_LIMITED', 429, 'Too many requests.');
  }
}

export class IdempotencyConflictError extends AppError {
  constructor() {
    super(
      'IDEMPOTENCY_CONFLICT',
      409,
      'Idempotency key has already been used with a different request payload.',
    );
  }
}

export interface InventoryShortage {
  ticketTierId: number;
  requested: number;
  available: number;
}

export class InsufficientInventoryError extends AppError {
  constructor(shortages: InventoryShortage[]) {
    super('INSUFFICIENT_INVENTORY', 409, 'Requested quantity exceeds availability.', {
      shortages,
    });
  }
}

export class PaymentDeclinedError extends AppError {
  constructor(reason: string, bookingPayload: ErrorDetails) {
    super('PAYMENT_FAILED', 422, 'Payment was declined.', {
      reason,
      booking: bookingPayload,
    });
  }
}
