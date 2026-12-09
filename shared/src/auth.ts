import { z } from 'zod';

export const LoginRequestSchema = z
  .object({ handle: z.string().min(1).max(100), password: z.string().min(1).max(200) })
  .strict();

export const SessionUserSchema = z
  .object({
    id: z.uuid(),
    handle: z.string(),
    displayName: z.string(),
    role: z.enum(['player', 'admin']),
  })
  .strict();

export const MeResponseSchema = z.object({ user: SessionUserSchema }).strict();
export const CsrfResponseSchema = z.object({ csrfToken: z.string().min(1) }).strict();

export type LoginRequest = z.infer<typeof LoginRequestSchema>;
export type SessionUser = z.infer<typeof SessionUserSchema>;
export type MeResponse = z.infer<typeof MeResponseSchema>;
export type CsrfResponse = z.infer<typeof CsrfResponseSchema>;
