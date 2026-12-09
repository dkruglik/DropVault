import { AppError } from '../../../shared/errors/index.js';

const MESSAGES = {
  ALREADY_CLAIMED: 'This gift was already claimed',
  EXPIRED: 'This gift link has expired',
  REVOKED: 'This gift was revoked',
} as const;

/** `410 Gone` with the precise reason (D32). */
export class GiftGoneError extends AppError {
  constructor(code: keyof typeof MESSAGES) {
    super(code, MESSAGES[code], 410);
  }
}
