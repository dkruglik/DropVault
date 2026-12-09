import { z } from 'zod';

export const ApiErrorSchema = z
  .object({
    error: z
      .object({
        code: z.string().min(1),
        message: z.string(),
        errorId: z.string().regex(/^[0-9a-f]{16}$/).optional(),
        fields: z.array(z.string()).optional(),
      })
      .strict(),
  })
  .strict();

export type ApiError = z.infer<typeof ApiErrorSchema>;
