// Mocked identity (no auth per the spec). The idempotency key is stable
// across retries of the same checkout attempt and rotated on success/reset.
const USER_ID_KEY = 'concert-booking.userId';

export function getOrCreateUserId(): string {
  const existing = localStorage.getItem(USER_ID_KEY);
  if (existing) return existing;
  const fresh = `user_${crypto.randomUUID()}`;
  localStorage.setItem(USER_ID_KEY, fresh);
  return fresh;
}

export function newIdempotencyKey(): string {
  return crypto.randomUUID();
}
