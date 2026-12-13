import { z } from 'zod';

const MAX_ITEMS_PER_BOOKING = 10;
const MAX_QUANTITY_PER_ITEM = 50;

export const createBookingSchema = z
  .object({
    userId: z.string().min(1).max(64),
    idempotencyKey: z.string().min(1).max(128),
    items: z
      .array(
        z.object({
          ticketTierId: z.number().int().positive(),
          quantity: z.number().int().min(1).max(MAX_QUANTITY_PER_ITEM),
        }),
      )
      .min(1)
      .max(MAX_ITEMS_PER_BOOKING),
    payment: z
      .object({
        outcome: z.enum(['success', 'failure', 'random']).optional(),
      })
      .optional(),
  })
  .superRefine((val, ctx) => {
    const seen = new Set<number>();
    for (const item of val.items) {
      if (seen.has(item.ticketTierId)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['items'],
          message: `Duplicate ticketTierId ${item.ticketTierId} — combine quantities instead.`,
        });
        return;
      }
      seen.add(item.ticketTierId);
    }
  });

export type CreateBookingInput = z.infer<typeof createBookingSchema>;
