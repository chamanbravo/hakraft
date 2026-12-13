import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(3000),
  LOG_LEVEL: z.enum(['trace', 'debug', 'info', 'warn', 'error', 'fatal']).default('info'),
  DATABASE_URL: z.string().url().default('postgres://booking:booking@localhost:5432/booking'),
  RESERVATION_TTL_SECONDS: z.coerce.number().int().positive().default(600),
  RATE_LIMIT_BOOKINGS_PER_MIN: z.coerce.number().int().positive().default(60),
  PAYMENT_DEFAULT_OUTCOME: z.enum(['success', 'failure', 'random']).default('success'),
  PAYMENT_LATENCY_MS: z.coerce.number().int().nonnegative().default(50),
});

export type AppEnv = z.infer<typeof envSchema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): AppEnv {
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    throw new Error(`Invalid environment: ${JSON.stringify(parsed.error.flatten().fieldErrors)}`);
  }
  return parsed.data;
}
